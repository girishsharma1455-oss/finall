import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import fs from 'node:fs';
import path from 'node:path';
import { prisma } from '../db/index.js';
import { config } from '../config.js';
import { id, nowIso } from '../lib/ids.js';
import { badRequest } from '../lib/errors.js';
import { ingestEmail, type IncomingAttachment, type IncomingEmail } from './ingest.js';
import { logEvent } from './store.js';

type MailboxRow = { id: string; tenantId: string; address: string; provider: string; imapHost: string | null; imapPort: number | null; imapUser: string | null; imapPassword: string | null; refreshToken?: string | null; accessToken?: string | null; tokenExpiry?: string | null; folder: string | null; status: string; lastSyncedAt: string | null };
const INVOICE_SUBJECT = /(invoice|inv\b|bill|receipt|statement|payment|amount due|past due)/i;

export async function listMailboxes(tenantId: string) {
  return prisma.mailbox.findMany({ where: { tenantId }, orderBy: { createdAt: 'desc' }, select: { id: true, tenantId: true, address: true, provider: true, imapHost: true, imapPort: true, imapUser: true, folder: true, status: true, lastSyncedAt: true, createdAt: true } });
}

export async function createMailbox(tenantId: string, input: { address: string; provider?: string; imapHost?: string; imapPort?: number; imapUser?: string; imapPassword?: string; folder?: string }) {
  if (!input.address) throw badRequest('Mailbox address is required');
  const mailbox = await prisma.mailbox.create({ data: { id: id('mbx'), tenantId, address: input.address.trim().toLowerCase(), provider: input.provider ?? 'imap', imapHost: input.imapHost ?? null, imapPort: input.imapPort ?? 993, imapUser: input.imapUser ?? null, imapPassword: input.imapPassword ?? null, folder: input.folder ?? 'INBOX', status: 'active', lastSyncedAt: null, createdAt: nowIso() } });
  await logEvent(tenantId, 'mailbox.connected', `Mailbox connected: ${input.address}`, 'mailbox', mailbox.id);
  const { imapPassword: _pw, ...safe } = mailbox as any;
  return safe;
}

function mailboxFromEnv(tenantId: string): MailboxRow | null {
  if (!config.imap.host || !config.imap.user || !config.imap.password) return null;
  return { id: 'mbx_env', tenantId, address: config.imap.user, provider: 'imap', imapHost: config.imap.host, imapPort: config.imap.port, imapUser: config.imap.user, imapPassword: config.imap.password, folder: config.imap.folder, status: 'active', lastSyncedAt: null };
}

async function resolveMailbox(tenantId: string, mailboxId?: string | null): Promise<MailboxRow> {
  if (mailboxId) {
    const row = await prisma.mailbox.findFirst({ where: { id: mailboxId, tenantId } });
    if (!row) throw badRequest('Mailbox not found');
    if (row.provider === 'gmail') {
      if (!row.refreshToken) throw badRequest('Gmail mailbox is not authorized. Click "Connect Gmail" again.');
      return row as any;
    }
    if (!row.imapHost || !row.imapUser || !row.imapPassword) throw badRequest('Mailbox is missing IMAP credentials');
    return row as any;
  }
  const env = mailboxFromEnv(tenantId);
  if (env) return env;
  const any = await prisma.mailbox.findFirst({
    where: { tenantId, status: 'active', OR: [{ imapHost: { not: null }, imapPassword: { not: null } }, { provider: 'gmail', refreshToken: { not: null } }] },
    orderBy: { createdAt: 'desc' },
  });
  if (!any) throw badRequest('No mailbox configured. Connect Gmail or add an IMAP mailbox, or set IMAP_* env vars.');
  return any as any;
}

function parsedToIncoming(parsed: Awaited<ReturnType<typeof simpleParser>>, uid?: number, fallbackMessageId?: string): IncomingEmail {
  const from = parsed.from?.value?.[0];
  const to = parsed.to && 'value' in parsed.to ? parsed.to.value?.[0] : undefined;
  const attachments: IncomingAttachment[] = (parsed.attachments || []).map((a) => ({ filename: a.filename || `attachment-${id('file')}`, mimeType: a.contentType || 'application/octet-stream', content: Buffer.isBuffer(a.content) ? a.content : Buffer.from(a.content) }));
  const messageId = parsed.messageId || fallbackMessageId || `<imap-${uid ?? Date.now()}-${Math.random().toString(16).slice(2)}@finall.local>`;
  return { messageId, fromAddress: from?.address || 'unknown@example.com', fromName: from?.name || null, toAddress: to?.address || null, subject: parsed.subject || '(no subject)', receivedAt: (parsed.date || new Date()).toISOString(), bodyText: parsed.text || null, bodyHtml: typeof parsed.html === 'string' ? parsed.html : null, attachments };
}

async function fetchImapMessages(mailbox: MailboxRow, limit: number): Promise<IncomingEmail[]> {
  const client = new ImapFlow({ host: mailbox.imapHost!, port: mailbox.imapPort ?? 993, secure: (mailbox.imapPort ?? 993) === 993, auth: { user: mailbox.imapUser!, pass: mailbox.imapPassword! }, logger: false });
  const out: IncomingEmail[] = [];
  await client.connect();
  try {
    const lock = await client.getMailboxLock(mailbox.folder || 'INBOX');
    try {
      let uids: number[] = [];
      try { const unseen = await client.search({ seen: false }); if (Array.isArray(unseen)) uids = unseen; } catch { /* fallback */ }
      if (uids.length === 0) {
        const mb = client.mailbox;
        const total = mb && typeof mb !== 'boolean' ? mb.exists : 0;
        const start = Math.max(1, total - limit + 1);
        if (total > 0) {
          for await (const msg of client.fetch(`${start}:*`, { envelope: true, source: true, uid: true, internalDate: true })) {
            out.push(parsedToIncoming(await simpleParser(msg.source as Buffer), msg.uid));
          }
          return out.slice(-limit).reverse();
        }
      }
      const selected = uids.slice(-limit);
      if (selected.length === 0) return out;
      for await (const msg of client.fetch(selected, { envelope: true, source: true, uid: true, internalDate: true, bodyStructure: true })) {
        out.push(parsedToIncoming(await simpleParser(msg.source as Buffer), msg.uid));
      }
    } finally { lock.release(); }
  } finally { await client.logout().catch(() => {}); }
  out.sort((a, b) => {
    const ai = INVOICE_SUBJECT.test(a.subject) ? 1 : 0;
    const bi = INVOICE_SUBJECT.test(b.subject) ? 1 : 0;
    if (bi !== ai) return bi - ai;
    return String(b.receivedAt ?? '').localeCompare(String(a.receivedAt ?? ''));
  });
  return out.slice(0, limit);
}

async function gmailAccessToken(mailbox: MailboxRow, forceRefresh = false): Promise<string> {
  const expiry = mailbox.tokenExpiry ? Date.parse(mailbox.tokenExpiry) : 0;
  if (!forceRefresh && mailbox.accessToken && expiry > Date.now() + 60_000) return mailbox.accessToken;
  if (!config.google.clientId || !config.google.clientSecret) throw badRequest('Google OAuth is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in backend/.env.');
  if (!mailbox.refreshToken) throw badRequest('Gmail mailbox has no refresh token. Click "Connect Gmail" again.');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.google.clientId, client_secret: config.google.clientSecret, refresh_token: mailbox.refreshToken, grant_type: 'refresh_token' }),
  });
  const data = await res.json().catch(() => ({})) as any;
  if (!res.ok || !data.access_token) throw badRequest(`Gmail token refresh failed: ${data.error_description || data.error || res.status}`);
  mailbox.accessToken = data.access_token;
  mailbox.tokenExpiry = new Date(Date.now() + Number(data.expires_in || 3600) * 1000).toISOString();
  if (mailbox.id !== 'mbx_env') {
    await prisma.mailbox.update({ where: { id: mailbox.id }, data: { accessToken: mailbox.accessToken, tokenExpiry: mailbox.tokenExpiry } }).catch(() => {});
  }
  return data.access_token;
}

async function gmailGet<T>(mailbox: MailboxRow, apiPath: string): Promise<T> {
  const url = `https://gmail.googleapis.com/gmail/v1/users/me${apiPath}`;
  let token = await gmailAccessToken(mailbox);
  let res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 401) {
    token = await gmailAccessToken(mailbox, true);
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  }
  const data = await res.json().catch(() => ({})) as any;
  if (!res.ok) throw badRequest(`Gmail API error (${res.status}): ${data?.error?.message || 'request failed'}`);
  return data as T;
}

async function fetchGmailMessages(mailbox: MailboxRow, limit: number): Promise<IncomingEmail[]> {
  const label = (mailbox.folder || 'INBOX').toUpperCase();
  const list = await gmailGet<{ messages?: { id: string }[] }>(mailbox, `/messages?maxResults=${limit}&labelIds=${encodeURIComponent(label)}`);
  const out: IncomingEmail[] = [];
  for (const m of (list.messages || []).slice(0, limit)) {
    const full = await gmailGet<{ id: string; raw?: string }>(mailbox, `/messages/${encodeURIComponent(m.id)}?format=raw`);
    if (!full.raw) continue;
    const raw = Buffer.from(full.raw.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    const parsed = await simpleParser(raw);
    out.push(parsedToIncoming(parsed, undefined, `<gmail-${full.id}@gmail.local>`));
  }
  out.sort((a, b) => {
    const ai = INVOICE_SUBJECT.test(a.subject) ? 1 : 0;
    const bi = INVOICE_SUBJECT.test(b.subject) ? 1 : 0;
    if (bi !== ai) return bi - ai;
    return String(b.receivedAt ?? '').localeCompare(String(a.receivedAt ?? ''));
  });
  return out.slice(0, limit);
}

async function fetchMailMessages(mailbox: MailboxRow, limit: number): Promise<IncomingEmail[]> {
  if (mailbox.provider === 'gmail') return fetchGmailMessages(mailbox, limit);
  return fetchImapMessages(mailbox, limit);
}

export async function syncMailbox(tenantId: string, opts: { mailboxId?: string | null; limit?: number } = {}) {
  const mailbox = await resolveMailbox(tenantId, opts.mailboxId ?? null);
  const messages = await fetchMailMessages(mailbox, Math.min(Math.max(opts.limit ?? 25, 1), 100));
  let createdInvoices = 0, processedEmails = 0, skipped = 0;
  const errors: { messageId: string; error: string }[] = [];
  for (const msg of messages) {
    try {
      const res = await ingestEmail(tenantId, { ...msg, mailboxId: mailbox.id === 'mbx_env' ? null : mailbox.id });
      processedEmails += 1; createdInvoices += res.createdInvoiceIds.length; if (res.skipped) skipped += 1;
    } catch (err) { errors.push({ messageId: msg.messageId, error: err instanceof Error ? err.message : String(err) }); }
  }
  if (mailbox.id !== 'mbx_env') await prisma.mailbox.update({ where: { id: mailbox.id }, data: { lastSyncedAt: nowIso() } }).catch(() => {});
  await logEvent(tenantId, 'mailbox.synced', `Mailbox sync finished (${processedEmails} emails, ${createdInvoices} invoices)`, 'mailbox', mailbox.id === 'mbx_env' ? null : mailbox.id, { processedEmails, createdInvoices, skipped, errors: errors.length });
  return { mailbox: mailbox.address, processedEmails, createdInvoices, skipped, errors };
}

export async function syncDemoInbox(tenantId: string) {
  const file = path.resolve(config.root, 'fixtures', 'demo-emails.json');
  if (!fs.existsSync(file)) throw badRequest('Demo fixtures not found. Expected backend/fixtures/demo-emails.json');
  const fixtures = JSON.parse(fs.readFileSync(file, 'utf8')) as any[];
  let createdInvoices = 0, processedEmails = 0, skipped = 0;
  const errors: { messageId: string; error: string }[] = [];
  for (const fx of fixtures) {
    try {
      const res = await ingestEmail(tenantId, { messageId: fx.messageId, fromAddress: fx.fromAddress, fromName: fx.fromName, toAddress: fx.toAddress, subject: fx.subject, receivedAt: fx.receivedAt, bodyText: fx.bodyText, attachments: (fx.attachments || []).map((a: any) => ({ filename: a.filename, mimeType: a.mimeType, content: Buffer.from(a.content, 'utf8') })) });
      processedEmails += 1; createdInvoices += res.createdInvoiceIds.length; if (res.skipped) skipped += 1;
    } catch (err) { errors.push({ messageId: fx.messageId, error: err instanceof Error ? err.message : String(err) }); }
  }
  await logEvent(tenantId, 'mailbox.demo_sync', `Demo inbox sync (${processedEmails} emails, ${createdInvoices} invoices)`, null, null, { processedEmails, createdInvoices, skipped });
  return { mailbox: 'demo-inbox@finall.local', processedEmails, createdInvoices, skipped, errors, source: 'demo' as const };
}

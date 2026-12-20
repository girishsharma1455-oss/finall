'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api, fmtDateTime } from '@/lib/api';
import { Panel, Empty, StatusBadge } from '@/components/ui';

export default function InboxPage() {
  const searchParams = useSearchParams();
  const [emails, setEmails] = useState<any[]>([]);
  const [mailboxes, setMailboxes] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [mb, setMb] = useState({ address: '', imapHost: '', imapPort: '993', imapUser: '', imapPassword: '', folder: 'INBOX' });

  useEffect(() => {
    if (searchParams.get('gmail') === 'connected') setNotice(`Gmail connected: ${searchParams.get('email') || ''}. Click "Sync mailbox" to scan recent inbox emails.`);
    if (searchParams.get('gmail') === 'error') setError(`Gmail connection failed: ${searchParams.get('message') || 'unknown error'}`);
  }, [searchParams]);

  async function load() {
    try {
      setError('');
      const [e, m] = await Promise.all([api<{ items: any[] }>('/emails'), api<{ items: any[] }>('/mailboxes')]);
      setEmails(e.items);
      setMailboxes(m.items);
    } catch (err: any) { setError(err.message); }
  }
  useEffect(() => { load(); }, []);


  async function syncMailbox() {
    setBusy('sync'); setError(''); setNotice('');
    try {
      const res: any = await api('/mailboxes/sync', { method: 'POST', body: {} });
      setNotice(`Mailbox sync complete: ${res.processedEmails} emails processed, ${res.createdInvoices} invoices created.`);
      await load();
    } catch (err: any) { setError(err.message); } finally { setBusy(''); }
  }

  async function addMailbox(e: React.FormEvent) {
    e.preventDefault();
    setBusy('add'); setError(''); setNotice('');
    try {
      await api('/mailboxes', { method: 'POST', body: { address: mb.address, imapHost: mb.imapHost, imapPort: Number(mb.imapPort || 993), imapUser: mb.imapUser, imapPassword: mb.imapPassword, folder: mb.folder || 'INBOX' } });
      setNotice('Mailbox connected. You can now run IMAP sync.');
      setMb({ address: '', imapHost: '', imapPort: '993', imapUser: '', imapPassword: '', folder: 'INBOX' });
      await load();
    } catch (err: any) { setError(err.message); } finally { setBusy(''); }
  }

  async function connectGmail() {
    setBusy('gmail'); setError(''); setNotice('');
    try {
      const res = await api<{ url: string }>('/integrations/gmail/connect');
      window.location.href = res.url;
    } catch (err: any) { setError(err.message); setBusy(''); }
  }

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 750, color: '#111827', letterSpacing: '-.02em' }}>Invoice inbox</div>
          <div className="muted" style={{ marginTop: 4 }}>Connect an AP mailbox, sync emails, and extract invoice data automatically.</div>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={connectGmail} disabled={!!busy}>{busy === 'gmail' ? 'Redirecting...' : 'Connect Gmail'}</button>
          <button className="btn btn-primary" onClick={syncMailbox} disabled={!!busy}>{busy === 'sync' ? 'Syncing...' : 'Sync mailbox'}</button>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {notice && <div className="success-banner">{notice}</div>}

      <div className="section-grid-2">
        <Panel title="Connected mailboxes" sub="IMAP mailboxes used to read invoice emails.">
          {mailboxes.length === 0 ? (
            <div className="muted" style={{ lineHeight: 1.7 }}>
              No mailbox configured yet. Connect an IMAP mailbox below, or configure IMAP via backend env vars (<span className="mono">IMAP_HOST</span>, <span className="mono">IMAP_USER</span>, <span className="mono">IMAP_PASSWORD</span>).
            </div>
          ) : (
            <div className="table-wrap">
              <table className="table" style={{ minWidth: 0 }}>
                <thead><tr><th>Address</th><th>Provider</th><th>Host</th><th>Folder</th><th>Last sync</th></tr></thead>
                <tbody>
                  {mailboxes.map((m: any) => (
                    <tr key={m.id}>
                      <td className="cell-primary">{m.address}</td>
                      <td>{m.provider === 'gmail' ? <span className="badge badge-green">Gmail</span> : <span className="badge">IMAP</span>}</td>
                      <td className="mono">{m.provider === 'gmail' ? 'Gmail API' : (m.imap_host || '—')}</td>
                      <td>{m.folder || 'INBOX'}</td>
                      <td className="muted">{m.last_synced_at ? fmtDateTime(m.last_synced_at) : 'Never'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Connect IMAP mailbox" sub="Add a mailbox for real email ingestion.">
          <form onSubmit={addMailbox} className="stack" style={{ gap: 12 }}>
            <div className="field"><label>Mailbox address</label><input className="input" value={mb.address} onChange={e => setMb({ ...mb, address: e.target.value })} placeholder="ap@company.com" required /></div>
            <div className="field"><label>IMAP host</label><input className="input" value={mb.imapHost} onChange={e => setMb({ ...mb, imapHost: e.target.value })} placeholder="imap.gmail.com" required /></div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="field"><label>Port</label><input className="input" value={mb.imapPort} onChange={e => setMb({ ...mb, imapPort: e.target.value })} /></div>
              <div className="field"><label>Folder</label><input className="input" value={mb.folder} onChange={e => setMb({ ...mb, folder: e.target.value })} /></div>
            </div>
            <div className="field"><label>IMAP user</label><input className="input" value={mb.imapUser} onChange={e => setMb({ ...mb, imapUser: e.target.value })} placeholder="ap@company.com" required /></div>
            <div className="field"><label>IMAP password / app password</label><input className="input" type="password" value={mb.imapPassword} onChange={e => setMb({ ...mb, imapPassword: e.target.value })} required /></div>
            <div><button className="btn btn-primary" type="submit" disabled={busy === 'add'}>{busy === 'add' ? 'Savingâ€¦' : 'Connect mailbox'}</button></div>
            <div className="small muted">Credentials are stored in the local demo database. For production, use a secret manager and a dedicated mailbox/app password.</div>
          </form>
        </Panel>
      </div>

      <Panel title="Ingested emails" sub="Emails read from the mailbox. Invoice-like messages are parsed into invoice records." noBody>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Received</th><th>From</th><th>Subject</th><th>Attachments</th><th>Invoices</th><th>Status</th></tr></thead>
            <tbody>
              {emails.length === 0 ? (
                <tr><td colSpan={6}><Empty title="No emails ingested yet" detail="Run demo sync or connect an IMAP mailbox." /></td></tr>
              ) : emails.map((e: any) => (
                <tr key={e.id}>
                  <td className="muted">{fmtDateTime(e.received_at)}</td>
                  <td>
                    <div className="cell-primary">{e.from_name || e.from_address}</div>
                    <div className="cell-secondary">{e.from_address}</div>
                  </td>
                  <td style={{ maxWidth: 420 }}>
                    <div className="cell-primary" style={{ fontWeight: 500 }}>{e.subject}</div>
                    {e.error && <div className="cell-secondary" style={{ color: '#b91c1c' }}>{e.error}</div>}
                  </td>
                  <td>{e.attachment_count}</td>
                  <td>{e.invoice_count > 0 ? <span className="badge badge-green">{e.invoice_count} created</span> : <span className="muted">â€”</span>}</td>
                  <td><StatusBadge status={e.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}



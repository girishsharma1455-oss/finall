'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, fmtDate, fmtMoney, fmtDateTime } from '@/lib/api';
import { StatCard, Panel, StatusBadge, SeverityBadge, Empty } from '@/components/ui';

type DashboardData = {
  stats: {
    invoices: { total: number; open: number; paid: number; disputed: number; totalCents: number; outstandingCents: number; paidCents: number };
    overdue: { count: number; cents: number };
    findings: { open: number; critical: number; high: number; atRiskCents: number };
  };
  monthly: { month: string; invoiced_cents: number; paid_cents: number; invoice_count: number }[];
  recentInvoices: any[];
  recentFindings: any[];
  lastAudit: any;
};

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [question, setQuestion] = useState('How many invoices are overdue?');
  const [answer, setAnswer] = useState('');
  const [asking, setAsking] = useState(false);

  async function load() {
    try {
      setError('');
      const res = await api<DashboardData>('/dashboard');
      setData(res);
    } catch (e: any) {
      setError(e.message || 'Failed to load dashboard');
    }
  }

  useEffect(() => { load(); }, []);

  async function runAction(name: string, fn: () => Promise<any>) {
    setBusy(name);
    setError('');
    try {
      await fn();
      await load();
    } catch (e: any) {
      setError(e.message || 'Action failed');
    } finally {
      setBusy('');
    }
  }

  async function ask() {
    setAsking(true); setAnswer('');
    try {
      const res = await api<{ answer: string }>('/chat', { method: 'POST', body: { question } });
      setAnswer(res.answer);
    } catch (e: any) { setAnswer(e.message || 'Failed to get answer'); }
    finally { setAsking(false); }
  }

  if (!data) return <div className="muted">{error ? <div className="error-banner">{error}</div> : 'Loading dashboardâ€¦'}</div>;

  const s = data.stats;
  const maxMonth = Math.max(1, ...data.monthly.map((m) => Math.max(m.invoiced_cents, m.paid_cents)));

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 750, color: '#111827', letterSpacing: '-.02em' }}>Accounts payable overview</div>
          <div className="muted" style={{ marginTop: 4 }}>Track invoice intake, payment matching, and audit risk across your workspace.</div>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={() => runAction('audit', () => api('/audit/run', { method: 'POST', body: {} }))} disabled={!!busy}>
            {busy === 'audit' ? 'Running auditâ€¦' : 'Run audit'}
          </button>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}

      <div className="stats-grid">
        <StatCard label="Outstanding balance" value={fmtMoney(s.invoices.outstandingCents)} tone="#2563eb" meta={<><strong>{s.invoices.open}</strong> open invoices</>} />
        <StatCard label="Paid (matched)" value={fmtMoney(s.invoices.paidCents)} tone="#059669" meta={<><strong>{s.invoices.paid}</strong> invoices paid</>} />
        <StatCard label="Overdue" value={fmtMoney(s.overdue.cents)} tone="#d97706" meta={<><strong>{s.overdue.count}</strong> overdue invoices</>} />
        <StatCard label="Audit risk (open)" value={fmtMoney(s.findings.atRiskCents)} tone="#dc2626" meta={<><strong>{s.findings.critical}</strong> critical, <strong>{s.findings.high}</strong> high</>} />
      </div>

      <div className="section-grid-2">
        <Panel title="Cash flow trend" sub="Invoiced vs. paid over the last 6 months.">
          <div style={{ display: 'flex', gap: 18, alignItems: 'flex-end', height: 220, padding: '10px 4px 0' }}>
            {data.monthly.map((m) => {
              const invH = Math.max(4, Math.round((m.invoiced_cents / maxMonth) * 160));
              const payH = Math.max(4, Math.round((m.paid_cents / maxMonth) * 160));
              const label = new Date(m.month + '-01T00:00:00Z').toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' });
              return (
                <div key={m.month} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'flex-end', height: 170 }}>
                    <div title={`Invoiced ${fmtMoney(m.invoiced_cents)}`} style={{ width: 18, height: invH, background: '#93c5fd', borderRadius: 6 }} />
                    <div title={`Paid ${fmtMoney(m.paid_cents)}`} style={{ width: 18, height: payH, background: '#2563eb', borderRadius: 6 }} />
                  </div>
                  <div style={{ fontSize: 11, color: '#6b7280', fontWeight: 600 }}>{label}</div>
                </div>
              );
            })}
          </div>
          <div style={{ display: 'flex', gap: 16, marginTop: 16, fontSize: 12, color: '#6b7280' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span style={{ width: 10, height: 10, background: '#93c5fd', borderRadius: 3 }} />Invoiced</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span style={{ width: 10, height: 10, background: '#2563eb', borderRadius: 3 }} />Paid</span>
          </div>
        </Panel>

        <Panel title="Audit status" sub={data.lastAudit ? `Last run ${fmtDateTime(data.lastAudit.started_at)}` : 'No audit run yet.'}>
          {data.lastAudit ? (
            <div className="stack">
              <div className="kv">
                <div className="kv-label">Status</div><div className="kv-value"><StatusBadge status={data.lastAudit.status === 'completed' ? 'processed' : data.lastAudit.status} /></div>
                <div className="kv-label">Invoices scanned</div><div className="kv-value">{data.lastAudit.invoices_scanned}</div>
                <div className="kv-label">Payments scanned</div><div className="kv-value">{data.lastAudit.payments_scanned}</div>
                <div className="kv-label">Findings</div><div className="kv-value">{data.lastAudit.findings_count}</div>
                <div className="kv-label">At-risk amount</div><div className="kv-value" style={{ fontWeight: 700, color: '#b91c1c' }}>{fmtMoney(data.lastAudit.at_risk_cents)}</div>
              </div>
              <div className="divider" />
              <div style={{ fontSize: 12, color: '#6b7280', lineHeight: 1.7 }}>
                The audit checks duplicates, amount mismatches, missing/invalid POs, vendor bank changes, overdue invoices, and payment reconciliation issues.
              </div>
            </div>
          ) : (
            <Empty title="No audit has run yet" detail="Sync the demo inbox or add invoices, then run an audit." />
          )}
        </Panel>
      </div>

      <div className="section-grid-2">
        <Panel title="Ask finall" sub="Ask questions about invoices, payments, overdue items, and audit risk (answers are based on your workspace data).">
          <div className="stack" style={{ gap: 12 }}>
            <div style={{ display: 'flex', gap: 10 }}>
              <input className="input" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. Which invoices are overdue?" onKeyDown={(e) => e.key === 'Enter' && ask()} />
              <button className="btn btn-primary" onClick={ask} disabled={asking || !question.trim()}>{asking ? 'Askingâ€¦' : 'Ask'}</button>
            </div>
            {answer && <div style={{ padding: 14, background: '#f8fafc', border: '1px solid #e5e7eb', borderRadius: 10, color: '#374151', lineHeight: 1.7 }}>{answer}</div>}
            <div className="small muted">Try: "How much is overdue?", "Any duplicate findings?", "Payment summary", "What is my total outstanding?"</div>
          </div>
        </Panel>

        <Panel title="Quick actions" sub="Common workflows for invoice operations.">
          <div className="stack" style={{ gap: 10 }}>
            <button className="btn" onClick={() => runAction('audit', () => api('/audit/run', { method: 'POST', body: {} }))} disabled={!!busy}>Run audit checks</button>
            <button className="btn" onClick={() => runAction('remind', async () => { const r: any = await api('/reminders/send', { method: 'POST', body: {} }); setAnswer(`Reminders logged: ${r.remindersLogged}. ${r.note}`); })} disabled={!!busy}>Generate due-date reminders</button>
            <div className="small muted">Connect an IMAP mailbox in Inbox, upload invoices, or enter them manually.</div>
          </div>
        </Panel>
      </div>

      <div className="section-grid-2">
        <Panel title="Recent invoices" sub="Latest invoices extracted from mail and manual entry." actions={<Link href="/invoices" className="btn btn-sm">View all</Link>} noBody>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Invoice</th><th>Vendor</th><th>Issue date</th><th>Amount</th><th>Status</th><th>Flags</th></tr></thead>
              <tbody>
                {data.recentInvoices.length === 0 ? (
                  <tr><td colSpan={6}><Empty title="No invoices yet" detail="Sync the demo inbox to ingest sample invoice emails." /></td></tr>
                ) : data.recentInvoices.map((inv: any) => (
                  <tr key={inv.id}>
                    <td>
                      <Link href={`/invoices/${inv.id}`} className="cell-primary" style={{ color: '#2563eb' }}>{inv.invoice_number || inv.id.slice(0, 10)}</Link>
                      <div className="cell-secondary">{inv.currency}</div>
                    </td>
                    <td>{inv.vendor_name || <span className="muted">Unknown vendor</span>}</td>
                    <td>{fmtDate(inv.issue_date)}</td>
                    <td style={{ fontWeight: 600, color: '#111827' }}>{fmtMoney(inv.total_cents, inv.currency)}</td>
                    <td><StatusBadge status={inv.status} /></td>
                    <td>{inv.open_findings > 0 ? <span className="badge badge-red">{inv.open_findings} finding{inv.open_findings > 1 ? 's' : ''}</span> : <span className="muted">â€”</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Open findings" sub="Highest-priority issues that need review." actions={<Link href="/audit" className="btn btn-sm">Review findings</Link>} noBody>
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 0 }}>
              <thead><tr><th>Severity</th><th>Finding</th></tr></thead>
              <tbody>
                {data.recentFindings.length === 0 ? (
                  <tr><td colSpan={2}><Empty title="No open findings" detail="Run an audit to check invoices and payments." /></td></tr>
                ) : data.recentFindings.map((f: any) => (
                  <tr key={f.id}>
                    <td><SeverityBadge severity={f.severity} /></td>
                    <td>
                      <div className="cell-primary" style={{ fontSize: 13 }}>{f.title}</div>
                      <div className="cell-secondary">{f.entity_label}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </>
  );
}


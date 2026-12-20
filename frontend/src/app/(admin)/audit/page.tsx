'use client';

import { useEffect, useState } from 'react';
import { api, fmtDateTime, fmtMoney } from '@/lib/api';
import { Panel, Empty, SeverityBadge, StatusBadge } from '@/components/ui';

export default function AuditPage() {
  const [findings, setFindings] = useState<any[]>([]);
  const [runs, setRuns] = useState<any[]>([]);
  const [status, setStatus] = useState('open');
  const [severity, setSeverity] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  async function load() {
    try {
      setError('');
      const params = new URLSearchParams();
      if (status) params.set('status', status);
      if (severity) params.set('severity', severity);
      const [f, r] = await Promise.all([api<{ items: any[] }>(`/audit/findings${params.toString() ? `?${params}` : ''}`), api<{ items: any[] }>('/audit/runs')]);
      setFindings(f.items);
      setRuns(r.items);
    } catch (e: any) { setError(e.message); }
  }
  useEffect(() => { load(); }, []); // initial

  async function runAudit() {
    setBusy('run'); setError(''); setNotice('');
    try {
      const res: any = await api('/audit/run', { method: 'POST', body: {} });
      setNotice(`Audit completed: ${res.summary.findings} findings (${res.summary.bySeverity.critical} critical, ${res.summary.bySeverity.high} high).`);
      await load();
    } catch (e: any) { setError(e.message); } finally { setBusy(''); }
  }

  async function updateFinding(id: string, next: string) {
    setBusy(id); setError('');
    try {
      await api(`/audit/findings/${id}`, { method: 'PATCH', body: { status: next } });
      await load();
    } catch (e: any) { setError(e.message); } finally { setBusy(''); }
  }

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 750, color: '#111827', letterSpacing: '-.02em' }}>Audit & findings</div>
          <div className="muted" style={{ marginTop: 4 }}>Automated checks for duplicate invoices, mismatches, missing POs, overdue bills, and payment anomalies.</div>
        </div>
        <div className="page-actions">
          <button className="btn btn-primary" onClick={runAudit} disabled={!!busy}>{busy === 'run' ? 'Running…' : 'Run audit now'}</button>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {notice && <div className="success-banner">{notice}</div>}

      <Panel
        title="Findings"
        sub="Review and resolve issues detected by the audit engine."
        actions={
          <div className="toolbar">
            <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              <option value="open">Open</option>
              <option value="acknowledged">Acknowledged</option>
              <option value="resolved">Resolved</option>
              <option value="false_positive">False positive</option>
            </select>
            <select className="select" value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="">All severities</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
            <button className="btn" onClick={load}>Apply</button>
          </div>
        }
        noBody
      >
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Severity</th><th>Finding</th><th>Entity</th><th>Impact</th><th>Status</th><th>Last seen</th><th>Action</th></tr></thead>
            <tbody>
              {findings.length === 0 ? <tr><td colSpan={7}><Empty title="No findings match this filter" detail="Try a different filter or run an audit." /></td></tr> : findings.map((f: any) => (
                <tr key={f.id}>
                  <td><SeverityBadge severity={f.severity} /></td>
                  <td style={{ minWidth: 320 }}>
                    <div className="cell-primary">{f.title}</div>
                    <div className="cell-secondary" style={{ whiteSpace: 'normal', lineHeight: 1.6 }}>{f.detail}</div>
                  </td>
                  <td>
                    <div style={{ fontSize: 13, color: '#374151' }}>{f.entity_label || f.entity_id}</div>
                    <div className="cell-secondary">{f.entity_type}</div>
                  </td>
                  <td style={{ fontWeight: 600 }}>{f.amount_impact_cents ? fmtMoney(f.amount_impact_cents, f.currency) : <span className="muted">—</span>}</td>
                  <td><StatusBadge status={f.status} /></td>
                  <td className="muted">{fmtDateTime(f.last_seen_at)}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {f.status !== 'acknowledged' && <button className="btn btn-sm" disabled={busy === f.id} onClick={() => updateFinding(f.id, 'acknowledged')}>Ack</button>}
                      {f.status !== 'resolved' && <button className="btn btn-sm" disabled={busy === f.id} onClick={() => updateFinding(f.id, 'resolved')}>Resolve</button>}
                      {f.status !== 'false_positive' && <button className="btn btn-sm" disabled={busy === f.id} onClick={() => updateFinding(f.id, 'false_positive')}>False positive</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel title="Audit runs" sub="History of audit executions." noBody>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Started</th><th>Trigger</th><th>Status</th><th>Invoices</th><th>Payments</th><th>Findings</th><th>At risk</th><th>Duration</th></tr></thead>
            <tbody>
              {runs.length === 0 ? <tr><td colSpan={8}><Empty title="No audit runs yet" detail="Run your first audit to see results here." /></td></tr> : runs.map((r: any) => (
                <tr key={r.id}>
                  <td className="muted">{fmtDateTime(r.started_at)}</td>
                  <td>{r.trigger}</td>
                  <td><StatusBadge status={r.status === 'completed' ? 'processed' : r.status === 'failed' ? 'error' : 'received'} /></td>
                  <td>{r.invoices_scanned}</td>
                  <td>{r.payments_scanned}</td>
                  <td style={{ fontWeight: 600 }}>{r.findings_count}</td>
                  <td style={{ fontWeight: 600, color: Number(r.at_risk_cents) > 0 ? '#b91c1c' : '#374151' }}>{fmtMoney(r.at_risk_cents)}</td>
                  <td className="muted">{r.duration_ms != null ? `${r.duration_ms} ms` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

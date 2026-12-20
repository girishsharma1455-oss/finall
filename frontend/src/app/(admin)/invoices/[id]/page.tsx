'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { api, fmtDate, fmtMoney, fmtDateTime } from '@/lib/api';
import { Panel, StatusBadge, SeverityBadge, Empty } from '@/components/ui';

export default function InvoiceDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [item, setItem] = useState<any>(null);
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');

  async function load() {
    try {
      setError('');
      const [invRes, sugRes] = await Promise.all([
        api<{ item: any }>(`/invoices/${id}`),
        api<{ items: any[] }>(`/invoices/${id}/match-suggestions`).catch(() => ({ items: [] })),
      ]);
      setItem(invRes.item);
      setSuggestions(sugRes.items || []);
    } catch (e: any) { setError(e.message); }
  }
  useEffect(() => { if (id) load(); }, [id]);

  async function setStatus(status: string) {
    setBusy(status); setError(''); setNotice('');
    try {
      await api(`/invoices/${id}/status`, { method: 'PATCH', body: { status } });
      setNotice(`Invoice marked as ${status}.`);
      await load();
    } catch (e: any) { setError(e.message); } finally { setBusy(''); }
  }

  async function allocate(paymentId: string, amountCents: number) {
    setBusy(paymentId); setError(''); setNotice('');
    try {
      await api(`/payments/${paymentId}/allocate`, { method: 'POST', body: { allocations: [{ invoiceId: id, amount: amountCents / 100 }] } });
      setNotice('Payment allocated to this invoice.');
      await load();
    } catch (e: any) { setError(e.message); } finally { setBusy(''); }
  }

  if (!item) return <div className="muted">{error ? <div className="error-banner">{error}</div> : 'Loading invoice…'}</div>;

  const balance = Number(item.total_cents || 0) - Number(item.paid_cents || 0);

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
            <Link href="/invoices" className="muted" style={{ fontSize: 13 }}>← Invoices</Link>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <div style={{ fontSize: 24, fontWeight: 750, color: '#111827', letterSpacing: '-.02em' }}>{item.invoice_number || 'Untitled invoice'}</div>
            <StatusBadge status={item.status} />
          </div>
          <div className="muted" style={{ marginTop: 6 }}>{item.vendor_name || 'Unknown vendor'} · {item.currency} · created {fmtDateTime(item.created_at)}</div>
        </div>
        <div className="page-actions">
          <button className="btn" onClick={() => setStatus('approved')} disabled={!!busy}>{busy === 'approved' ? 'Saving…' : 'Approve'}</button>
          <button className="btn" onClick={() => setStatus('disputed')} disabled={!!busy}>{busy === 'disputed' ? 'Saving…' : 'Mark disputed'}</button>
          <button className="btn" onClick={() => setStatus('paid')} disabled={!!busy}>{busy === 'paid' ? 'Saving…' : 'Mark paid'}</button>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {notice && <div className="success-banner">{notice}</div>}

      <div className="stats-grid">
        <div className="stat-card"><div className="stat-label">Invoice total</div><div className="stat-value">{fmtMoney(item.total_cents, item.currency)}</div><div className="stat-meta">Tax {fmtMoney(item.tax_cents, item.currency)}</div></div>
        <div className="stat-card"><div className="stat-label">Paid</div><div className="stat-value" style={{ color: '#059669' }}>{fmtMoney(item.paid_cents, item.currency)}</div><div className="stat-meta">{item.allocations?.length || 0} allocation(s)</div></div>
        <div className="stat-card"><div className="stat-label">Balance due</div><div className="stat-value" style={{ color: balance > 1 ? '#b45309' : '#111827' }}>{fmtMoney(balance, item.currency)}</div><div className="stat-meta">Due {fmtDate(item.due_date)}</div></div>
        <div className="stat-card"><div className="stat-label">Extraction confidence</div><div className="stat-value">{Math.round((Number(item.confidence) || 0) * 100)}%</div><div className="stat-meta">Source: {item.source}</div></div>
      </div>

      <div className="detail-grid">
        <div className="stack">
          <Panel title="Invoice details" sub="Extracted fields from the source email/attachment.">
            <div className="kv">
              <div className="kv-label">Vendor</div><div className="kv-value">{item.vendor_name || '—'} {item.vendor_status && <span style={{ marginLeft: 8 }}><StatusBadge status={item.vendor_status} /></span>}</div>
              <div className="kv-label">Invoice number</div><div className="kv-value mono">{item.invoice_number || '—'}</div>
              <div className="kv-label">PO number</div><div className="kv-value mono">{item.po_number || '—'}</div>
              <div className="kv-label">Issue date</div><div className="kv-value">{fmtDate(item.issue_date)}</div>
              <div className="kv-label">Due date</div><div className="kv-value">{fmtDate(item.due_date)}</div>
              <div className="kv-label">Currency</div><div className="kv-value">{item.currency}</div>
              <div className="kv-label">Subtotal</div><div className="kv-value">{fmtMoney(item.subtotal_cents, item.currency)}</div>
              <div className="kv-label">Tax</div><div className="kv-value">{fmtMoney(item.tax_cents, item.currency)}</div>
              <div className="kv-label">Total</div><div className="kv-value" style={{ fontWeight: 700 }}>{fmtMoney(item.total_cents, item.currency)}</div>
              <div className="kv-label">Bank account</div><div className="kv-value mono">{item.bank_account || '—'}</div>
              <div className="kv-label">Source email</div><div className="kv-value">{item.email_subject ? <>{item.email_subject}<div className="cell-secondary">{item.email_from} · {fmtDateTime(item.email_received_at)}</div></> : '—'}</div>
            </div>
          </Panel>

          <Panel title="Line items" sub="Parsed invoice lines used for amount validation." noBody>
            <div className="table-wrap">
              <table className="table" style={{ minWidth: 0 }}>
                <thead><tr><th>#</th><th>Description</th><th>Qty</th><th>Unit price</th><th>Amount</th></tr></thead>
                <tbody>
                  {(!item.lines || item.lines.length === 0) ? (
                    <tr><td colSpan={5}><Empty title="No line items parsed" detail="The extractor couldn't confidently detect a line-item table." /></td></tr>
                  ) : item.lines.map((l: any) => (
                    <tr key={l.id}>
                      <td className="muted">{l.line_no}</td>
                      <td>{l.description}</td>
                      <td>{l.quantity}</td>
                      <td>{fmtMoney(l.unit_price_cents, item.currency)}</td>
                      <td style={{ fontWeight: 600 }}>{fmtMoney(l.amount_cents, item.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel title="Payment allocations" sub="Payments matched to this invoice." noBody>
            <div className="table-wrap">
              <table className="table" style={{ minWidth: 0 }}>
                <thead><tr><th>Paid at</th><th>Reference</th><th>Method</th><th>Allocated</th></tr></thead>
                <tbody>
                  {(!item.allocations || item.allocations.length === 0) ? (
                    <tr><td colSpan={4}><Empty title="No payments allocated" detail="Match a suggested payment or record one manually." /></td></tr>
                  ) : item.allocations.map((a: any) => (
                    <tr key={a.id}>
                      <td>{fmtDate(a.paid_at)}</td>
                      <td className="mono">{a.reference || a.bank_reference || '—'}</td>
                      <td className="muted">{a.method}</td>
                      <td style={{ fontWeight: 600 }}>{fmtMoney(a.amount_cents, item.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>

        <div className="stack">
          <Panel title="Audit findings" sub="Issues detected for this invoice.">
            {(!item.findings || item.findings.length === 0) ? (
              <Empty title="No findings" detail="This invoice passed the current audit checks." />
            ) : (
              <div className="stack" style={{ gap: 12 }}>
                {item.findings.map((f: any) => (
                  <div key={f.id} style={{ padding: 12, border: '1px solid #e5e7eb', borderRadius: 10, background: '#fcfcfd' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start', marginBottom: 8 }}>
                      <SeverityBadge severity={f.severity} />
                      <StatusBadge status={f.status} />
                    </div>
                    <div style={{ fontWeight: 700, color: '#111827', marginBottom: 4, fontSize: 13 }}>{f.title}</div>
                    <div style={{ fontSize: 12, color: '#6b7280', lineHeight: 1.7 }}>{f.detail}</div>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel title="Payment match suggestions" sub="Unallocated or partially allocated payments that may match.">
            {suggestions.length === 0 ? (
              <Empty title="No suggestions" detail="No likely payment matches found." />
            ) : (
              <div className="stack" style={{ gap: 12 }}>
                {suggestions.map((p: any) => (
                  <div key={p.id} style={{ padding: 12, border: '1px solid #e5e7eb', borderRadius: 10 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, marginBottom: 6 }}>
                      <div style={{ fontWeight: 700, color: '#111827' }}>{fmtMoney(p.remaining_cents, p.currency)}</div>
                      <div className="muted small">{fmtDate(p.paid_at)}</div>
                    </div>
                    <div className="small muted" style={{ marginBottom: 6 }}>{p.vendor_name || 'Unknown vendor'} · {p.reference || 'No reference'}</div>
                    <div className="pill-list" style={{ marginBottom: 10 }}>
                      {p.reasons.map((r: string) => <span key={r} className="badge badge-blue">{r}</span>)}
                    </div>
                    <button className="btn btn-sm" onClick={() => allocate(p.id, Math.min(p.remaining_cents, balance > 0 ? balance : p.remaining_cents))} disabled={!!busy}>
                      {busy === p.id ? 'Allocating…' : 'Allocate to invoice'}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}

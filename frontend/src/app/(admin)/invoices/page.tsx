'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, fmtDate, fmtMoney, getToken, API_URL } from '@/lib/api';
import { Panel, Empty, StatusBadge } from '@/components/ui';

export default function InvoicesPage() {
  const router = useRouter();
  const [items, setItems] = useState<any[]>([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  async function load() {
    setLoading(true);
    try {
      setError('');
      const params = new URLSearchParams();
      if (q) params.set('q', q);
      if (status) params.set('status', status);
      const res = await api<{ items: any[] }>(`/invoices${params.toString() ? `?${params}` : ''}`);
      setItems(res.items);
    } catch (e: any) { setError(e.message); }
    finally { setLoading(false); }
  }

  useEffect(() => { load(); }, []); // initial

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true); setError(''); setNotice('');
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch(`${API_URL}/invoices/upload`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error?.message || 'Upload failed');
      setNotice(data.ok ? `Invoice extracted: ${data.item?.invoice_number || data.invoiceId}` : (data.message || 'Uploaded'));
      await load();
    } catch (err: any) {
      setError(err.message || 'Upload failed');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  }

  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 22, fontWeight: 750, color: '#111827', letterSpacing: '-.02em' }}>Invoices</div>
          <div className="muted" style={{ marginTop: 4 }}>All invoices extracted from emails, uploads, or entered manually.</div>
        </div>
        <div className="page-actions">
          <label className="btn btn-primary" style={{ cursor: uploading ? 'not-allowed' : 'pointer' }}>
            {uploading ? 'Uploading…' : 'Upload invoice (PDF/photo)'}
            <input type="file" accept=".pdf,.txt,.html,.htm,.png,.jpg,.jpeg,.csv" style={{ display: 'none' }} onChange={onUpload} disabled={uploading} />
          </label>
        </div>
      </div>

      {error && <div className="error-banner">{error}</div>}
      {notice && <div className="success-banner">{notice}</div>}

      <Panel
        title="Invoice register"
        sub={`${items.length} invoice${items.length === 1 ? '' : 's'}`}
        actions={
          <div className="toolbar">
            <input className="input" placeholder="Search invoice, vendor, PO…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && load()} />
            <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All statuses</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="scheduled">Scheduled</option>
              <option value="paid">Paid</option>
              <option value="disputed">Disputed</option>
              <option value="void">Void</option>
            </select>
            <button className="btn" onClick={load} disabled={loading}>{loading ? 'Loading…' : 'Filter'}</button>
          </div>
        }
        noBody
      >
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Invoice</th><th>Vendor</th><th>PO</th><th>Issue</th><th>Due</th><th>Amount</th><th>Paid</th><th>Status</th><th>Flags</th></tr></thead>
            <tbody>
              {items.length === 0 && !loading ? (
                <tr><td colSpan={9}><Empty title="No invoices found" detail="Sync the demo inbox or adjust your filters." /></td></tr>
              ) : items.map((inv: any) => {
                const balance = Number(inv.total_cents || 0) - Number(inv.paid_cents || 0);
                return (
                  <tr key={inv.id} className="row-link" onClick={() => router.push(`/invoices/${inv.id}`)}>
                    <td>
                      <div className="cell-primary" style={{ color: '#2563eb' }}>{inv.invoice_number || inv.id.slice(0, 10)}</div>
                      <div className="cell-secondary">{inv.source}</div>
                    </td>
                    <td>{inv.vendor_name || <span className="muted">Unknown</span>}</td>
                    <td className="mono">{inv.po_number || <span className="muted">—</span>}</td>
                    <td className="muted">{fmtDate(inv.issue_date)}</td>
                    <td className="muted">{fmtDate(inv.due_date)}</td>
                    <td style={{ fontWeight: 650, color: '#111827' }}>{fmtMoney(inv.total_cents, inv.currency)}</td>
                    <td>
                      <div>{fmtMoney(inv.paid_cents, inv.currency)}</div>
                      {balance > 1 && <div className="cell-secondary">Due {fmtMoney(balance, inv.currency)}</div>}
                    </td>
                    <td><StatusBadge status={inv.status} /></td>
                    <td>{inv.open_findings > 0 ? <span className="badge badge-red">{inv.open_findings} open</span> : <span className="muted">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

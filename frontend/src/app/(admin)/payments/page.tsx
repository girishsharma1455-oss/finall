'use client';

import { useEffect, useState } from 'react';
import { api, fmtDate, fmtMoney } from '@/lib/api';
import { Panel, Empty } from '@/components/ui';

export default function PaymentsPage() {
  const [items, setItems] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ vendorId: '', paidAt: new Date().toISOString().slice(0, 10), amount: '', currency: 'USD', method: 'ach', reference: '', memo: '' });

  async function load() {
    try {
      setError('');
      const [p, v] = await Promise.all([api<{ items: any[] }>('/payments'), api<{ items: any[] }>('/vendors')]);
      setItems(p.items);
      setVendors(v.items);
    } catch (e: any) { setError(e.message); }
  }
  useEffect(() => { load(); }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(''); setNotice('');
    try {
      await api('/payments', { method: 'POST', body: { ...form, vendorId: form.vendorId || null, amount: Number(form.amount) } });
      setNotice('Payment recorded.');
      setForm({ ...form, amount: '', reference: '', memo: '' });
      await load();
    } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }

  return (
    <>
      <div>
        <div style={{ fontSize: 22, fontWeight: 750, color: '#111827', letterSpacing: '-.02em' }}>Payments</div>
        <div className="muted" style={{ marginTop: 4 }}>Track outgoing payments and reconcile them against invoices.</div>
      </div>
      {error && <div className="error-banner">{error}</div>}
      {notice && <div className="success-banner">{notice}</div>}

      <div className="section-grid-2">
        <Panel title="Payment ledger" sub={`${items.length} payment${items.length === 1 ? '' : 's'} recorded`} noBody>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Date</th><th>Vendor</th><th>Reference</th><th>Method</th><th>Amount</th><th>Allocated</th><th>Status</th></tr></thead>
              <tbody>
                {items.length === 0 ? <tr><td colSpan={7}><Empty title="No payments yet" detail="Record a payment or sync demo data." /></td></tr> : items.map((p: any) => {
                  const allocated = Number(p.allocated_cents || 0);
                  const amt = Number(p.amount_cents || 0);
                  const status = allocated === 0 ? 'Unmatched' : Math.abs(allocated - amt) <= 1 ? 'Matched' : allocated < amt ? 'Partial' : 'Over-allocated';
                  const color = status === 'Matched' ? '#047857' : status === 'Unmatched' ? '#b45309' : '#b91c1c';
                  return (
                    <tr key={p.id}>
                      <td className="muted">{fmtDate(p.paid_at)}</td>
                      <td>{p.vendor_name || <span className="muted">Unknown</span>}</td>
                      <td><div className="mono">{p.reference || '—'}</div>{p.memo && <div className="cell-secondary">{p.memo}</div>}</td>
                      <td className="muted">{p.method}</td>
                      <td style={{ fontWeight: 650, color: '#111827' }}>{fmtMoney(p.amount_cents, p.currency)}</td>
                      <td>{fmtMoney(p.allocated_cents, p.currency)}</td>
                      <td><span style={{ fontSize: 12, fontWeight: 700, color }}>{status}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Record payment" sub="Add a manual/bank payment for reconciliation.">
          <form className="stack" style={{ gap: 12 }} onSubmit={submit}>
            <div className="field">
              <label>Vendor</label>
              <select className="select" value={form.vendorId} onChange={(e) => setForm({ ...form, vendorId: e.target.value })}>
                <option value="">Select vendor (optional)</option>
                {vendors.map((v: any) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="field"><label>Payment date</label><input className="input" type="date" value={form.paidAt} onChange={(e) => setForm({ ...form, paidAt: e.target.value })} required /></div>
              <div className="field"><label>Amount</label><input className="input" type="number" step="0.01" min="0" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="0.00" required /></div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div className="field"><label>Method</label>
                <select className="select" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                  <option value="ach">ACH</option><option value="wire">Wire</option><option value="card">Card</option><option value="check">Check</option><option value="other">Other</option>
                </select>
              </div>
              <div className="field"><label>Currency</label><input className="input" value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value.toUpperCase() })} /></div>
            </div>
            <div className="field"><label>Reference</label><input className="input" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} placeholder="Bank reference / txn id" /></div>
            <div className="field"><label>Memo</label><input className="input" value={form.memo} onChange={(e) => setForm({ ...form, memo: e.target.value })} placeholder="Optional note" /></div>
            <div><button className="btn btn-primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Record payment'}</button></div>
          </form>
        </Panel>
      </div>
    </>
  );
}

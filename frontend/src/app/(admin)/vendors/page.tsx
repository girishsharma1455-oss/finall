'use client';

import { useEffect, useState } from 'react';
import { api, fmtMoney } from '@/lib/api';
import { Panel, Empty, StatusBadge } from '@/components/ui';

export default function VendorsPage() {
  const [items, setItems] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState({ name: '', email: '', taxId: '', bankName: '', bankAccount: '' });

  async function load() {
    try { setError(''); const res = await api<{ items: any[] }>('/vendors'); setItems(res.items); }
    catch (e: any) { setError(e.message); }
  }
  useEffect(() => { load(); }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy('create'); setError(''); setNotice('');
    try {
      await api('/vendors', { method: 'POST', body: { ...form, status: 'active' } });
      setForm({ name: '', email: '', taxId: '', bankName: '', bankAccount: '' });
      setNotice('Vendor saved.');
      await load();
    } catch (e: any) { setError(e.message); } finally { setBusy(''); }
  }

  async function setStatus(id: string, status: string) {
    setBusy(id); setError('');
    try { await api(`/vendors/${id}/status`, { method: 'PATCH', body: { status } }); await load(); }
    catch (e: any) { setError(e.message); } finally { setBusy(''); }
  }

  return (
    <>
      <div>
        <div style={{ fontSize: 22, fontWeight: 750, color: '#111827', letterSpacing: '-.02em' }}>Vendors</div>
        <div className="muted" style={{ marginTop: 4 }}>Manage vendor master data and bank details used for audit checks.</div>
      </div>
      {error && <div className="error-banner">{error}</div>}
      {notice && <div className="success-banner">{notice}</div>}

      <div className="section-grid-2">
        <Panel title="Vendor directory" sub={`${items.length} vendor${items.length === 1 ? '' : 's'}`} noBody>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>Vendor</th><th>Status</th><th>Invoices</th><th>Billed</th><th>Paid</th><th>Action</th></tr></thead>
              <tbody>
                {items.length === 0 ? <tr><td colSpan={6}><Empty title="No vendors yet" detail="Vendors are created automatically when invoices are ingested." /></td></tr> : items.map((v: any) => (
                  <tr key={v.id}>
                    <td>
                      <div className="cell-primary">{v.name}</div>
                      <div className="cell-secondary">{v.email || 'No email'}{v.bank_account ? ` · acct ${String(v.bank_account).slice(-4).padStart(String(v.bank_account).length, '•')}` : ''}</div>
                    </td>
                    <td><StatusBadge status={v.status} /></td>
                    <td>{v.invoice_count}</td>
                    <td>{fmtMoney(v.billed_cents, v.currency || 'USD')}</td>
                    <td>{fmtMoney(v.paid_cents, v.currency || 'USD')}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {v.status !== 'active' && <button className="btn btn-sm" onClick={() => setStatus(v.id, 'active')} disabled={busy === v.id}>Verify</button>}
                        {v.status !== 'blocked' && <button className="btn btn-sm btn-danger" onClick={() => setStatus(v.id, 'blocked')} disabled={busy === v.id}>Block</button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel title="Add vendor" sub="Create or update a vendor record (name match updates existing).">
          <form className="stack" style={{ gap: 12 }} onSubmit={create}>
            <div className="field"><label>Vendor name</label><input className="input" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required /></div>
            <div className="field"><label>Email</label><input className="input" type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></div>
            <div className="field"><label>Tax ID</label><input className="input" value={form.taxId} onChange={e => setForm({ ...form, taxId: e.target.value })} /></div>
            <div className="field"><label>Bank name</label><input className="input" value={form.bankName} onChange={e => setForm({ ...form, bankName: e.target.value })} /></div>
            <div className="field"><label>Bank account</label><input className="input" value={form.bankAccount} onChange={e => setForm({ ...form, bankAccount: e.target.value })} placeholder="Used for bank-change audit checks" /></div>
            <div><button className="btn btn-primary" type="submit" disabled={busy === 'create'}>{busy === 'create' ? 'Saving…' : 'Save vendor'}</button></div>
          </form>
        </Panel>
      </div>
    </>
  );
}

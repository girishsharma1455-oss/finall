'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, fmtDateTime } from '@/lib/api';

type DocType = 'RICH_TEXT' | 'SPREADSHEET';

type DocListItem = {
  id: string;
  title: string;
  type: DocType;
  createdAt: string;
  updatedAt: string;
};

function typeLabel(type: DocType): string {
  return type === 'SPREADSHEET' ? 'Spreadsheet' : 'Document';
}

export default function DocsPage() {
  const router = useRouter();
  const [items, setItems] = useState<DocListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState<DocType | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const res = await api<{ items: DocListItem[] }>('/docs');
      setItems(res.items || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createDoc(type: DocType) {
    setError('');
    setCreating(type);
    try {
      const res = await api<{ item: DocListItem }>(`/docs`, {
        method: 'POST',
        body: { type },
      });
      router.push('/docs/' + res.item.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to create document');
      setCreating(null);
    }
  }

  async function deleteDoc(id: string, title: string) {
    const ok = window.confirm(`Delete "${title || 'Untitled'}"? This cannot be undone.`);
    if (!ok) return;
    setError('');
    setDeletingId(id);
    try {
      await api<{ ok: true }>(`/docs/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setItems((prev) => prev.filter((d) => d.id !== id));
    } catch (err: any) {
      setError(err?.message || 'Failed to delete document');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="stack">
      <div className="panel">
        <div className="panel-header">
          <div>
            <div className="panel-title">Documents</div>
            <div className="panel-sub">Create and manage rich text documents and spreadsheets for your workspace.</div>
          </div>
          <div className="page-actions">
            <button
              className="btn btn-primary"
              onClick={() => void createDoc('RICH_TEXT')}
              disabled={creating !== null}
            >
              {creating === 'RICH_TEXT' ? 'Creating…' : 'New document'}
            </button>
            <button
              className="btn"
              onClick={() => void createDoc('SPREADSHEET')}
              disabled={creating !== null}
            >
              {creating === 'SPREADSHEET' ? 'Creating…' : 'New spreadsheet'}
            </button>
          </div>
        </div>

        {error && <div className="error-banner" style={{ margin: '16px 20px 0' }}>{error}</div>}

        <div className="table-wrap">
          {loading ? (
            <div className="empty-state">
              <div className="empty-title">Loading documents…</div>
              <div className="muted">Fetching your workspace documents.</div>
            </div>
          ) : items.length === 0 ? (
            <div className="empty-state">
              <div className="empty-title">No documents yet</div>
              <div className="muted" style={{ marginBottom: 14 }}>
                Create a document or spreadsheet to get started.
              </div>
              <div className="page-actions" style={{ justifyContent: 'center' }}>
                <button className="btn btn-primary btn-sm" onClick={() => void createDoc('RICH_TEXT')} disabled={creating !== null}>
                  New document
                </button>
                <button className="btn btn-sm" onClick={() => void createDoc('SPREADSHEET')} disabled={creating !== null}>
                  New spreadsheet
                </button>
              </div>
            </div>
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Type</th>
                  <th>Updated</th>
                  <th style={{ width: 100, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((doc) => (
                  <tr
                    key={doc.id}
                    className="row-link"
                    onClick={() => router.push('/docs/' + doc.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        router.push('/docs/' + doc.id);
                      }
                    }}
                    tabIndex={0}
                    role="link"
                  >
                    <td>
                      <div className="cell-primary">{doc.title || 'Untitled'}</div>
                    </td>
                    <td>
                      <span className={`badge ${doc.type === 'SPREADSHEET' ? 'badge-green' : 'badge-blue'}`}>
                        {typeLabel(doc.type)}
                      </span>
                    </td>
                    <td className="muted">{fmtDateTime(doc.updatedAt)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="page-actions" style={{ justifyContent: 'flex-end' }} onClick={(e) => e.stopPropagation()}>
                        <button
                          className="btn btn-ghost btn-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            router.push('/docs/' + doc.id);
                          }}
                        >
                          Open
                        </button>
                        <button
                          className="btn btn-danger btn-sm"
                          onClick={(e) => {
                            e.stopPropagation();
                            void deleteDoc(doc.id, doc.title);
                          }}
                          disabled={deletingId === doc.id}
                        >
                          {deletingId === doc.id ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

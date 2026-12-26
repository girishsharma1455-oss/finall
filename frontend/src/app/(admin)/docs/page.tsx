'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, fmtDateTime } from '@/lib/api';
import {
  Badge,
  ConfirmDialog,
  Empty,
  ErrorBanner,
  PageHeader,
  TableSkeleton,
  Tabs,
} from '@/components/ui';

type DocType = 'RICH_TEXT' | 'SPREADSHEET';
type FilterTab = 'ALL' | DocType;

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
  const [confirmTarget, setConfirmTarget] = useState<DocListItem | null>(null);
  const [tab, setTab] = useState<FilterTab>('ALL');
  const [search, setSearch] = useState('');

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
      const res = await api<{ item: DocListItem }>('/docs', {
        method: 'POST',
        body: { type },
      });
      router.push('/docs/' + res.item.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to create document');
      setCreating(null);
    }
  }

  async function confirmDelete() {
    if (!confirmTarget) return;
    const { id } = confirmTarget;
    setError('');
    setDeletingId(id);
    try {
      await api<{ ok: true }>(`/docs/${encodeURIComponent(id)}`, { method: 'DELETE' });
      setItems((prev) => prev.filter((d) => d.id !== id));
      setConfirmTarget(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to delete document');
    } finally {
      setDeletingId(null);
    }
  }

  const counts = useMemo(() => {
    let rich = 0;
    let sheet = 0;
    for (const d of items) {
      if (d.type === 'SPREADSHEET') sheet += 1;
      else rich += 1;
    }
    return { all: items.length, rich, sheet };
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((d) => {
      if (tab !== 'ALL' && d.type !== tab) return false;
      if (q && !(d.title || 'Untitled').toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, tab, search]);

  return (
    <div className="stack">
      <PageHeader
        title="Documents"
        subtitle="Create and manage rich text documents and spreadsheets for your workspace."
        actions={
          <>
            <button
              className="btn btn-secondary"
              onClick={() => void createDoc('SPREADSHEET')}
              disabled={creating !== null}
            >
              {creating === 'SPREADSHEET' ? 'Creating…' : 'New spreadsheet'}
            </button>
            <button
              className="btn btn-primary"
              onClick={() => void createDoc('RICH_TEXT')}
              disabled={creating !== null}
            >
              {creating === 'RICH_TEXT' ? 'Creating…' : 'New document'}
            </button>
          </>
        }
      />

      {error && (
        <ErrorBanner
          message={error}
          actions={
            <button className="btn btn-sm" onClick={() => void load()}>
              Retry
            </button>
          }
        />
      )}

      <div className="panel">
        <div className="panel-header">
          <Tabs<FilterTab>
            ariaLabel="Filter documents by type"
            value={tab}
            onChange={setTab}
            items={[
              { value: 'ALL', label: 'All', count: counts.all },
              { value: 'RICH_TEXT', label: 'Documents', count: counts.rich },
              { value: 'SPREADSHEET', label: 'Spreadsheets', count: counts.sheet },
            ]}
          />
          <input
            type="search"
            className="input"
            placeholder="Filter by title…"
            aria-label="Filter documents by title"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ width: 220, minHeight: 34, padding: '6px 12px', fontSize: 13 }}
          />
        </div>

        <div className="table-wrap">
          {loading ? (
            <TableSkeleton rows={5} label="Loading documents" />
          ) : filtered.length === 0 ? (
            <Empty
              title={items.length === 0 ? 'No documents yet' : 'No matching documents'}
              detail={
                items.length === 0
                  ? 'Create a document or spreadsheet to get started.'
                  : 'Try switching tabs or clearing your search query.'
              }
              action={
                items.length === 0 ? (
                  <div className="page-actions" style={{ justifyContent: 'center' }}>
                    <button
                      className="btn btn-primary btn-sm"
                      onClick={() => void createDoc('RICH_TEXT')}
                      disabled={creating !== null}
                    >
                      New document
                    </button>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => void createDoc('SPREADSHEET')}
                      disabled={creating !== null}
                    >
                      New spreadsheet
                    </button>
                  </div>
                ) : (
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setTab('ALL');
                      setSearch('');
                    }}
                  >
                    Reset filters
                  </button>
                )
              }
            />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Type</th>
                  <th>Updated</th>
                  <th style={{ width: 150, textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((doc) => (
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
                    aria-label={`Open ${doc.title || 'Untitled'}`}
                  >
                    <td>
                      <div className="cell-primary">{doc.title || 'Untitled'}</div>
                    </td>
                    <td>
                      <Badge kind={doc.type === 'SPREADSHEET' ? 'cyan' : 'purple'}>
                        {typeLabel(doc.type)}
                      </Badge>
                    </td>
                    <td className="muted tabular">{fmtDateTime(doc.updatedAt)}</td>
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
                          aria-label={`Delete ${doc.title || 'Untitled'}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmTarget(doc);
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

      <ConfirmDialog
        open={confirmTarget !== null}
        title="Delete document"
        message={
          <>
            Delete <strong style={{ color: 'var(--text)' }}>&ldquo;{confirmTarget?.title || 'Untitled'}&rdquo;</strong>? This action cannot be undone.
          </>
        }
        confirmLabel="Delete"
        danger
        busy={deletingId !== null}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}

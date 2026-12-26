'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, fmtDateTime } from '@/lib/api';
import {
  Badge,
  ConfirmDialog,
  Empty,
  ErrorBanner,
  Modal,
  PageHeader,
  StatCard,
  StatGridSkeleton,
} from '@/components/ui';
import {
  WHITEBOARD_TEMPLATES,
  type WhiteboardSummary,
  type WhiteboardTemplate,
} from '@/lib/whiteboards';

export default function WhiteboardsPage() {
  const router = useRouter();
  const [items, setItems] = useState<WhiteboardSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [template, setTemplate] = useState<WhiteboardTemplate>('blank');
  const [creating, setCreating] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<WhiteboardSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<{ items: WhiteboardSummary[] }>('/whiteboards');
      setItems(res.items || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load whiteboards');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createBoard(e: React.FormEvent) {
    e.preventDefault();
    setFormErr('');
    if (title.trim().length < 2) {
      setFormErr('Title must be at least 2 characters.');
      return;
    }
    setCreating(true);
    try {
      const res = await api<{ item: { id: string } }>('/whiteboards', {
        method: 'POST',
        body: { title: title.trim(), template },
      });
      setCreateOpen(false);
      setTitle('');
      setTemplate('blank');
      router.push(`/whiteboards/${res.item.id}`);
    } catch (err: any) {
      setFormErr(err?.message || 'Failed to create whiteboard');
    } finally {
      setCreating(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api(`/whiteboards/${deleteTarget.id}`, { method: 'DELETE' });
      setItems((prev) => prev.filter((b) => b.id !== deleteTarget.id));
      setDeleteTarget(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to delete whiteboard');
    } finally {
      setDeleting(false);
    }
  }

  const totalNodes = items.reduce((s, b) => s + b.nodeCount, 0);

  return (
    <div className="stack">
      <PageHeader
        title="Whiteboards"
        subtitle="Brainstorm on an infinite canvas and convert ideas directly into synced project tasks."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            New whiteboard
          </button>
        }
      />

      {error && (
        <ErrorBanner
          message={error}
          actions={<button className="btn btn-sm" onClick={() => void load()}>Retry</button>}
        />
      )}

      {loading ? (
        <StatGridSkeleton count={3} />
      ) : (
        <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          <StatCard label="Boards" value={items.length} tone="var(--brand)" />
          <StatCard label="Canvas items" value={totalNodes} meta="Stickies, shapes, frames & embeds" tone="var(--accent-2)" />
          <StatCard label="Templates" value={WHITEBOARD_TEMPLATES.length} meta="Ready-to-use layouts" tone="var(--ok)" />
        </div>
      )}

      {loading ? (
        <div className="project-grid">
          <div className="skeleton" style={{ height: 148, borderRadius: 10 }} />
          <div className="skeleton" style={{ height: 148, borderRadius: 10 }} />
          <div className="skeleton" style={{ height: 148, borderRadius: 10 }} />
        </div>
      ) : items.length === 0 ? (
        <div className="panel">
          <Empty
            title="No whiteboards yet"
            detail="Start from a blank canvas, sprint retro, user journey, or system architecture template."
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreateOpen(true)}>
                Create whiteboard
              </button>
            }
          />
        </div>
      ) : (
        <div className="project-grid">
          {items.map((b) => (
            <div key={b.id} className="quick-card" style={{ gap: 10 }}>
              <div className="quick-card-head">
                <Badge kind={b.template === 'blank' ? 'gray' : b.template === 'retro' ? 'green' : b.template === 'journey' ? 'cyan' : 'purple'}>
                  {b.template}
                </Badge>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ minHeight: 26, padding: '2px 8px', color: 'var(--danger-text)' }}
                  onClick={() => setDeleteTarget(b)}
                  aria-label={`Delete ${b.title}`}
                >
                  Delete
                </button>
              </div>
              <Link href={`/whiteboards/${b.id}`} style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1 }}>
                <div className="quick-card-title" style={{ fontSize: 16 }}>{b.title}</div>
                <div className="quick-card-desc tabular">
                  {b.nodeCount} item{b.nodeCount === 1 ? '' : 's'} · v{b.boardVersion}
                </div>
                <div className="quick-card-cta" style={{ color: 'var(--text-soft)', fontWeight: 500 }}>
                  Updated {fmtDateTime(b.updatedAt)}
                </div>
              </Link>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        title="Create whiteboard"
        onClose={() => setCreateOpen(false)}
        size="lg"
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            <button type="submit" form="new-board-form" className="btn btn-primary btn-sm" disabled={creating}>
              {creating ? 'Creating…' : 'Create whiteboard'}
            </button>
          </>
        }
      >
        <form id="new-board-form" onSubmit={createBoard}>
          {formErr && (
            <div style={{ marginBottom: 12 }}>
              <ErrorBanner message={formErr} />
            </div>
          )}
          <div className="field">
            <label htmlFor="wb-title">Board title</label>
            <input
              id="wb-title"
              className="input"
              placeholder="Q1 Kickoff Brainstorm"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <div className="label">Starter template</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10 }}>
              {WHITEBOARD_TEMPLATES.map((t) => {
                const active = template === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTemplate(t.key)}
                    style={{
                      textAlign: 'left',
                      padding: 12,
                      borderRadius: 8,
                      border: `1px solid ${active ? 'var(--brand)' : 'var(--line)'}`,
                      background: active ? 'var(--brand-soft)' : 'var(--bg-secondary)',
                    }}
                  >
                    <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>{t.label}</div>
                    <div className="small muted" style={{ marginTop: 4 }}>{t.description}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete whiteboard"
        message={<>Delete <strong>{deleteTarget?.title}</strong>? Linked project tasks will remain intact.</>}
        confirmLabel="Delete"
        danger
        busy={deleting}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

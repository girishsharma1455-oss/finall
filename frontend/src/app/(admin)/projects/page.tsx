'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import {
  Badge,
  Empty,
  ErrorBanner,
  Modal,
  PageHeader,
  StatCard,
  StatGridSkeleton,
} from '@/components/ui';
import type { ProjectSummary } from '@/lib/projects';

export default function ProjectsPage() {
  const router = useRouter();
  const [items, setItems] = useState<ProjectSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);

  const [name, setName] = useState('');
  const [keyPrefix, setKeyPrefix] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [formErr, setFormErr] = useState('');

  function resetCreateModal() {
    setName('');
    setKeyPrefix('');
    setDescription('');
    setFormErr('');
  }

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<{ items: ProjectSummary[] }>('/projects');
      setItems(res.items || []);
    } catch (err: any) {
      setError(err?.message || 'Failed to load projects');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createProject(e: React.FormEvent) {
    e.preventDefault();
    setFormErr('');
    const cleanKey = keyPrefix.trim().toUpperCase();
    if (!/^[A-Z][A-Z0-9]{1,7}$/.test(cleanKey)) {
      setFormErr('Key prefix must be 2–8 uppercase letters/digits starting with a letter.');
      return;
    }
    setCreating(true);
    try {
      const res = await api<{ item: { id: string } }>('/projects', {
        method: 'POST',
        body: {
          name: name.trim(),
          keyPrefix: cleanKey,
          description: description.trim() || undefined,
        },
      });
      setModalOpen(false);
      resetCreateModal();
      router.push(`/projects/${res.item.id}`);
    } catch (err: any) {
      setFormErr(err?.message || 'Failed to create project');
    } finally {
      setCreating(false);
    }
  }

  const totalTasks = items.reduce((s, p) => s + p.totalTasks, 0);
  const doneTasks = items.reduce((s, p) => s + p.doneTasks, 0);
  const activeSprints = items.filter((p) => p.activeCycle?.type === 'sprint').length;

  return (
    <div className="stack">
      <PageHeader
        title="Projects"
        subtitle="Manage boards, sprints, milestones, assignees, due dates, and dependencies."
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setModalOpen(true)}>
            New project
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
          <StatCard label="Active projects" value={items.length} tone="var(--brand)" />
          <StatCard label="Total tasks" value={totalTasks} meta={`${doneTasks} completed`} tone="var(--accent-2)" />
          <StatCard label="Active sprints" value={activeSprints} tone="var(--ok)" />
        </div>
      )}

      {loading ? (
        <div className="project-grid">
          <div className="skeleton" style={{ height: 156, borderRadius: 10 }} />
          <div className="skeleton" style={{ height: 156, borderRadius: 10 }} />
          <div className="skeleton" style={{ height: 156, borderRadius: 10 }} />
        </div>
      ) : items.length === 0 ? (
        <div className="panel">
          <Empty
            title="No projects yet"
            detail="Create your first project to organize tasks in Kanban boards, lists, sprints, and dependency graphs."
            action={
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setModalOpen(true)}>
                Create project
              </button>
            }
          />
        </div>
      ) : (
        <div className="project-grid">
          {items.map((p) => {
            const pct = p.totalTasks > 0 ? Math.round((p.doneTasks / p.totalTasks) * 100) : 0;
            return (
              <Link key={p.id} href={`/projects/${p.id}`} className="quick-card" style={{ gap: 10 }}>
                <div className="quick-card-head">
                  <Badge kind="purple">{p.keyPrefix}</Badge>
                  {p.activeCycle && (
                    <Badge kind={p.activeCycle.type === 'sprint' ? 'cyan' : 'amber'}>
                      {p.activeCycle.name}
                    </Badge>
                  )}
                </div>
                <div>
                  <div className="quick-card-title" style={{ fontSize: 16 }}>{p.name}</div>
                  {p.description && (
                    <div className="quick-card-desc" style={{ marginTop: 4 }}>{p.description}</div>
                  )}
                </div>
                <div style={{ marginTop: 'auto' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>
                    <span className="tabular">{p.doneTasks} / {p.totalTasks} done</span>
                    <span className="tabular">{pct}%</span>
                  </div>
                  <div className="progress">
                    <span style={{ width: `${pct}%`, background: pct === 100 && p.totalTasks > 0 ? 'var(--ok)' : 'var(--brand)' }} />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        title="Create project"
        onClose={() => {
          setModalOpen(false);
          resetCreateModal();
        }}
        footer={
          <>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setModalOpen(false);
                resetCreateModal();
              }}
            >
              Cancel
            </button>
            <button type="submit" form="new-project-form" className="btn btn-primary btn-sm" disabled={creating}>
              {creating ? 'Creating…' : 'Create project'}
            </button>
          </>
        }
      >
        <form id="new-project-form" onSubmit={createProject}>
          {formErr && (
            <div style={{ marginBottom: 12 }}>
              <ErrorBanner message={formErr} />
            </div>
          )}
          <div className="form-row">
            <div className="field">
              <label htmlFor="prj-name">Project name</label>
              <input
                id="prj-name"
                className="input"
                placeholder="Checkout Revamp"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="prj-key">Key prefix</label>
              <input
                id="prj-key"
                className="input mono"
                placeholder="PRJ"
                value={keyPrefix}
                onChange={(e) =>
                  setKeyPrefix(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))
                }
                required
              />
              <div className="field-hint">Used in task codes like {keyPrefix || 'PRJ'}-1.</div>
            </div>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="prj-desc">Description</label>
            <textarea
              id="prj-desc"
              className="input"
              style={{ minHeight: 84 }}
              placeholder="Optional summary of goals and scope…"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtDateTime } from '@/lib/api';
import { Badge, Empty, ErrorBanner, PageHeader, StatCard, StatGridSkeleton, TableSkeleton, Tabs } from '@/components/ui';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  formatDuration,
  isTicketOverdue,
  parseTags,
  priorityTone,
  statusTone,
  type TicketCategory,
  type TicketListResponse,
  type TicketPriority,
  type TicketStatus,
} from '@/lib/tickets';

export default function SupportPage() {
  const [data, setData] = useState<TicketListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<TicketStatus | ''>('');
  const [priority, setPriority] = useState<TicketPriority | ''>('');
  const [category, setCategory] = useState<TicketCategory | ''>('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set('q', q.trim());
      if (status) params.set('status', status);
      if (priority) params.set('priority', priority);
      if (category) params.set('category', category);
      const qs = params.toString();
      const res = await api<TicketListResponse>(`/tickets${qs ? `?${qs}` : ''}`);
      setData(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to load tickets');
    } finally {
      setLoading(false);
    }
  }, [q, status, priority, category]);

  useEffect(() => {
    void load();
  }, [load]);

  const items = data?.items || [];
  const isAdmin = data?.scope === 'all';
  const hasFilters = Boolean(q || status || priority || category);

  return (
    <div className="stack">
      <PageHeader
        title="Support"
        subtitle={isAdmin ? 'Track and manage support tickets across your workspace.' : 'Create and track your support requests.'}
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Link href="/contact" className="btn btn-secondary">
              Contact by mail
            </Link>
            <Link href="/support/new" className="btn btn-primary">
              New ticket
            </Link>
          </div>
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

      {loading && !data ? (
        <StatGridSkeleton count={4} />
      ) : (
        isAdmin &&
        data?.kpis && (
          <div className="ticket-kpis">
            <StatCard label="Open" value={data.kpis.open} meta="Needs attention" />
            <StatCard label="In progress" value={data.kpis.inProgress} meta="Being worked on" />
            <StatCard
              label="Urgent"
              value={data.kpis.urgent}
              meta="High impact open tickets"
              tone={data.kpis.urgent > 0 ? 'var(--danger)' : undefined}
            />
            <StatCard
              label="Resolved"
              value={data.kpis.resolved}
              meta="Resolved or closed"
              tone="var(--ok)"
            />
          </div>
        )
      )}

      <div className="panel">
        <div className="panel-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <Tabs<TicketStatus | ''>
              ariaLabel="Filter tickets by status"
              value={status}
              onChange={setStatus}
              items={[
                { value: '', label: 'All' },
                ...TICKET_STATUSES.map((s) => ({ value: s as TicketStatus | '', label: s })),
              ]}
            />
            <span className="panel-sub tabular" style={{ marginTop: 0 }}>
              {loading ? 'Loading…' : `${data?.total ?? 0} ticket${(data?.total ?? 0) === 1 ? '' : 's'}`}
            </span>
          </div>
          {hasFilters && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setQ('');
                setStatus('');
                setPriority('');
                setCategory('');
              }}
            >
              Clear filters
            </button>
          )}
        </div>

        <div className="panel-body" style={{ paddingBottom: loading || items.length === 0 ? undefined : 12 }}>
          <div className="ticket-toolbar" style={{ marginBottom: 0 }}>
            <div className="field grow">
              <label htmlFor="ticket-search">Search</label>
              <input
                id="ticket-search"
                className="input"
                type="search"
                placeholder="Search by ticket ID, subject, or name"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="ticket-status">Status</label>
              <select
                id="ticket-status"
                className="select"
                value={status}
                onChange={(e) => setStatus(e.target.value as TicketStatus | '')}
              >
                <option value="">All statuses</option>
                {TICKET_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ticket-priority">Priority</label>
              <select
                id="ticket-priority"
                className="select"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TicketPriority | '')}
              >
                <option value="">All priorities</option>
                {TICKET_PRIORITIES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ticket-category">Category</label>
              <select
                id="ticket-category"
                className="select"
                value={category}
                onChange={(e) => setCategory(e.target.value as TicketCategory | '')}
              >
                <option value="">All categories</option>
                {TICKET_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="table-wrap" style={{ borderTop: '1px solid var(--line)' }}>
          {loading ? (
            <TableSkeleton rows={5} label="Loading tickets" />
          ) : items.length === 0 ? (
            <Empty
              title="No tickets found"
              detail={hasFilters ? 'Try adjusting your filters.' : 'When you create a support ticket, it will appear here.'}
              action={
                !hasFilters ? (
                  <Link href="/support/new" className="btn btn-primary btn-sm">
                    Create ticket
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>Ticket</th>
                  <th>Subject</th>
                  {isAdmin && <th>Requester</th>}
                  <th>Priority</th>
                  <th>Status</th>
                  <th>Est. / Actual</th>
                  <th>Due</th>
                  <th>Last updated</th>
                </tr>
              </thead>
              <tbody>
                {items.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <Link href={`/support/${t.id}`} className="link mono">
                        {t.ticketNumber}
                      </Link>
                    </td>
                    <td>
                      <Link href={`/support/${t.id}`}>
                        <div className="ticket-subject">{t.subject}</div>
                        <div className="ticket-meta">
                          {t.category}
                          {t.attachmentCount ? ` · ${t.attachmentCount} attachment${t.attachmentCount === 1 ? '' : 's'}` : ''}
                          {t.tags ? ` · ${parseTags(t.tags).slice(0, 3).join(', ')}` : ''}
                        </div>
                      </Link>
                    </td>
                    {isAdmin && (
                      <td>
                        <div className="cell-primary" style={{ fontWeight: 500 }}>{t.createdByName}</div>
                        <div className="cell-secondary">{t.createdByEmail}</div>
                      </td>
                    )}
                    <td>
                      <Badge kind={priorityTone(t.priority)}>{t.priority}</Badge>
                    </td>
                    <td>
                      <Badge kind={statusTone(t.status)}>
                        <span className="dot" aria-hidden="true" />
                        {t.status}
                      </Badge>
                    </td>
                    <td className="muted tabular" style={{ whiteSpace: 'nowrap' }}>
                      {t.estimatedMinutes != null || t.completionMinutes != null
                        ? `${formatDuration(t.estimatedMinutes)} / ${formatDuration(t.completionMinutes)}`
                        : '—'}
                    </td>
                    <td className="muted tabular" style={{ whiteSpace: 'nowrap' }}>
                      {t.dueDate ? (
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <span>{t.dueDate}</span>
                          {isTicketOverdue(t.dueDate, t.status) && <Badge kind="red">Overdue</Badge>}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="muted tabular" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(t.updatedAt)}</td>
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

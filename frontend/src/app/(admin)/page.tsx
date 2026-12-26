'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, fmtDateTime } from '@/lib/api';
import {
  Badge,
  BarChart,
  Empty,
  ErrorBanner,
  HorizontalBars,
  PageHeader,
  Panel,
  StatCard,
  StatGridSkeleton,
  TableSkeleton,
} from '@/components/ui';
import { priorityTone, statusTone, type TicketListResponse } from '@/lib/tickets';

type DocType = 'RICH_TEXT' | 'SPREADSHEET';
type DocListItem = {
  id: string;
  title: string;
  type: DocType;
  createdAt: string;
  updatedAt: string;
};

export default function DashboardPage() {
  const router = useRouter();
  const [docs, setDocs] = useState<DocListItem[]>([]);
  const [tickets, setTickets] = useState<TicketListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState<DocType | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [docsRes, ticketsRes] = await Promise.allSettled([
        api<{ items: DocListItem[] }>('/docs'),
        api<TicketListResponse>('/tickets'),
      ]);
      if (docsRes.status === 'fulfilled') setDocs(docsRes.value.items || []);
      if (ticketsRes.status === 'fulfilled') setTickets(ticketsRes.value);
      if (docsRes.status === 'rejected' && ticketsRes.status === 'rejected') {
        setError('Could not load workspace overview. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function createDoc(type: DocType) {
    setCreating(type);
    setError('');
    try {
      const res = await api<{ item: DocListItem }>('/docs', { method: 'POST', body: { type } });
      router.push(`/docs/${res.item.id}`);
    } catch (err: any) {
      setError(err?.message || 'Failed to create document');
      setCreating(null);
    }
  }

  const metrics = useMemo(() => {
    const richTextCount = docs.filter((d) => d.type === 'RICH_TEXT').length;
    const sheetCount = docs.filter((d) => d.type === 'SPREADSHEET').length;
    const ticketItems = tickets?.items || [];
    const openCount = tickets?.kpis?.open ?? ticketItems.filter((t) => t.status === 'Open').length;
    const inProgressCount = tickets?.kpis?.inProgress ?? ticketItems.filter((t) => t.status === 'In Progress').length;
    const resolvedCount =
      tickets?.kpis?.resolved ?? ticketItems.filter((t) => t.status === 'Resolved' || t.status === 'Closed').length;
    const urgentCount =
      tickets?.kpis?.urgent ??
      ticketItems.filter((t) => t.priority === 'Urgent' && t.status !== 'Resolved' && t.status !== 'Closed').length;
    const closedCount = ticketItems.filter((t) => t.status === 'Closed').length;
    return {
      totalDocs: docs.length,
      richTextCount,
      sheetCount,
      totalTickets: tickets?.total ?? ticketItems.length,
      openCount,
      inProgressCount,
      resolvedCount,
      urgentCount,
      closedCount,
    };
  }, [docs, tickets]);

  const ticketChartData = [
    { label: 'Open', value: metrics.openCount, color: 'var(--accent-2)' },
    { label: 'In Progress', value: metrics.inProgressCount, color: 'var(--warn)' },
    { label: 'Resolved', value: metrics.resolvedCount, color: 'var(--ok)' },
    { label: 'Urgent', value: metrics.urgentCount, color: 'var(--danger)' },
  ];

  const docBreakdown = [
    { label: 'Rich text documents', value: metrics.richTextCount, color: 'var(--brand)' },
    { label: 'Spreadsheets', value: metrics.sheetCount, color: 'var(--accent-2)' },
  ];

  const recentDocs = docs.slice(0, 5);
  const recentTickets = (tickets?.items || []).slice(0, 5);

  return (
    <div className="stack">
      <PageHeader
        title="Welcome back"
        subtitle="Overview of your documents, spreadsheets, and support activity."
        actions={
          <>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void createDoc('SPREADSHEET')}
              disabled={creating !== null}
            >
              {creating === 'SPREADSHEET' ? 'Creating…' : 'New spreadsheet'}
            </button>
            <button
              type="button"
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
            <button type="button" className="btn btn-sm" onClick={() => void load()}>
              Retry
            </button>
          }
        />
      )}

      {loading ? (
        <StatGridSkeleton count={4} />
      ) : (
        <div className="stats-grid">
          <StatCard
            label="Documents"
            value={metrics.totalDocs}
            meta={`${metrics.richTextCount} rich text · ${metrics.sheetCount} sheets`}
            tone="var(--brand)"
          />
          <StatCard
            label="Spreadsheets"
            value={metrics.sheetCount}
            meta="Interactive workbooks"
            tone="var(--accent-2)"
          />
          <StatCard
            label="Open tickets"
            value={metrics.openCount}
            meta={`${metrics.inProgressCount} in progress`}
            tone={metrics.openCount > 0 ? 'var(--warn)' : undefined}
          />
          <StatCard
            label="Resolved"
            value={metrics.resolvedCount}
            meta={metrics.urgentCount > 0 ? `${metrics.urgentCount} urgent active` : 'No urgent active'}
            tone={metrics.urgentCount > 0 ? 'var(--danger)' : 'var(--ok)'}
          />
        </div>
      )}

      <div className="dashboard-charts">
        <Panel title="Ticket status overview" sub="Live distribution across your workspace queue">
          {loading ? (
            <div style={{ display: 'flex', gap: 14, alignItems: 'flex-end', height: 180 }}>
              <div className="skeleton" style={{ flex: 1, height: '45%' }} />
              <div className="skeleton" style={{ flex: 1, height: '75%' }} />
              <div className="skeleton" style={{ flex: 1, height: '60%' }} />
              <div className="skeleton" style={{ flex: 1, height: '30%' }} />
            </div>
          ) : (
            <BarChart data={ticketChartData} />
          )}
        </Panel>

        <Panel title="Content mix" sub="Documents vs. spreadsheets stored in workspace">
          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="skeleton" style={{ height: 24, width: '100%' }} />
              <div className="skeleton" style={{ height: 24, width: '100%' }} />
            </div>
          ) : metrics.totalDocs === 0 ? (
            <Empty
              title="No files yet"
              detail="Create your first document or spreadsheet to populate analytics."
            />
          ) : (
            <HorizontalBars data={docBreakdown} />
          )}
        </Panel>
      </div>

      <div className="quick-actions-grid">
        <button
          type="button"
          className="quick-card"
          style={{ textAlign: 'left' }}
          onClick={() => void createDoc('RICH_TEXT')}
          disabled={creating !== null}
        >
          <div className="quick-card-head">
            <span className="quick-card-title">Draft a document</span>
            <Badge kind="purple">Docs</Badge>
          </div>
          <div className="quick-card-desc">Rich text editor with tables, links, formatting, and autosave.</div>
          <div className="quick-card-cta">{creating === 'RICH_TEXT' ? 'Creating…' : 'Create document →'}</div>
        </button>

        <button
          type="button"
          className="quick-card"
          style={{ textAlign: 'left' }}
          onClick={() => void createDoc('SPREADSHEET')}
          disabled={creating !== null}
        >
          <div className="quick-card-head">
            <span className="quick-card-title">Build a spreadsheet</span>
            <Badge kind="cyan">Sheets</Badge>
          </div>
          <div className="quick-card-desc">Organize AP schedules, formulas, and reconciliations in sheets.</div>
          <div className="quick-card-cta">{creating === 'SPREADSHEET' ? 'Creating…' : 'Create spreadsheet →'}</div>
        </button>

        <Link href="/support/new" className="quick-card">
          <div className="quick-card-head">
            <span className="quick-card-title">Open a ticket</span>
            <Badge kind="amber">Support</Badge>
          </div>
          <div className="quick-card-desc">Attach screenshots or PDFs and track responses in real time.</div>
          <div className="quick-card-cta">New support ticket →</div>
        </Link>
      </div>

      <div className="section-grid-2">
        <Panel
          title="Recent documents"
          sub={loading ? 'Loading…' : `${recentDocs.length} most recently updated`}
          actions={
            <Link href="/docs" className="btn btn-ghost btn-sm">
              View all
            </Link>
          }
          noBody
        >
          {loading ? (
            <TableSkeleton rows={4} label="Loading recent documents" />
          ) : recentDocs.length === 0 ? (
            <Empty
              title="No documents yet"
              detail="Create a document or spreadsheet to see it here."
            />
          ) : (
            <div className="table-wrap">
              <table className="table" style={{ minWidth: 420 }}>
                <thead>
                  <tr>
                    <th>Title</th>
                    <th>Type</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {recentDocs.map((doc) => (
                    <tr
                      key={doc.id}
                      className="row-link"
                      onClick={() => router.push(`/docs/${doc.id}`)}
                    >
                      <td className="cell-primary">{doc.title || 'Untitled'}</td>
                      <td>
                        <Badge kind={doc.type === 'SPREADSHEET' ? 'cyan' : 'purple'}>
                          {doc.type === 'SPREADSHEET' ? 'Sheet' : 'Doc'}
                        </Badge>
                      </td>
                      <td className="muted tabular" style={{ whiteSpace: 'nowrap' }}>
                        {fmtDateTime(doc.updatedAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel
          title="Recent tickets"
          sub={loading ? 'Loading…' : `${recentTickets.length} latest requests`}
          actions={
            <Link href="/support" className="btn btn-ghost btn-sm">
              View all
            </Link>
          }
          noBody
        >
          {loading ? (
            <TableSkeleton rows={4} label="Loading recent tickets" />
          ) : recentTickets.length === 0 ? (
            <Empty
              title="No tickets yet"
              detail="Support requests submitted by your team will appear here."
            />
          ) : (
            <div className="table-wrap">
              <table className="table" style={{ minWidth: 420 }}>
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>Priority</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {recentTickets.map((t) => (
                    <tr
                      key={t.id}
                      className="row-link"
                      onClick={() => router.push(`/support/${t.id}`)}
                    >
                      <td>
                        <div className="cell-primary">{t.subject}</div>
                        <div className="cell-secondary mono">{t.ticketNumber}</div>
                      </td>
                      <td>
                        <Badge kind={priorityTone(t.priority)}>{t.priority}</Badge>
                      </td>
                      <td>
                        <Badge kind={statusTone(t.status)}>
                          <span className="dot" aria-hidden="true" />
                          {t.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}

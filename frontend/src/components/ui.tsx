'use client';

import React from 'react';

export function Badge({ kind, children }: { kind: 'gray' | 'blue' | 'green' | 'amber' | 'red' | 'orange'; children: React.ReactNode }) {
  return <span className={`badge badge-${kind}`}>{children}</span>;
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { kind: 'gray' | 'blue' | 'green' | 'amber' | 'red' | 'orange'; label: string }> = {
    pending: { kind: 'amber', label: 'Pending' },
    approved: { kind: 'blue', label: 'Approved' },
    scheduled: { kind: 'blue', label: 'Scheduled' },
    paid: { kind: 'green', label: 'Paid' },
    disputed: { kind: 'red', label: 'Disputed' },
    void: { kind: 'gray', label: 'Void' },
    open: { kind: 'amber', label: 'Open' },
    acknowledged: { kind: 'blue', label: 'Acknowledged' },
    resolved: { kind: 'green', label: 'Resolved' },
    false_positive: { kind: 'gray', label: 'False positive' },
    active: { kind: 'green', label: 'Active' },
    unverified: { kind: 'amber', label: 'Unverified' },
    blocked: { kind: 'red', label: 'Blocked' },
    processed: { kind: 'green', label: 'Processed' },
    received: { kind: 'blue', label: 'Received' },
    skipped: { kind: 'gray', label: 'Skipped' },
    error: { kind: 'red', label: 'Error' },
  };
  const v = map[status] || { kind: 'gray' as const, label: status };
  return <Badge kind={v.kind}><span className="dot" />{v.label}</Badge>;
}

export function SeverityBadge({ severity }: { severity: string }) {
  const map: Record<string, { kind: 'gray' | 'blue' | 'green' | 'amber' | 'red' | 'orange'; label: string }> = {
    critical: { kind: 'red', label: 'Critical' },
    high: { kind: 'orange', label: 'High' },
    medium: { kind: 'amber', label: 'Medium' },
    low: { kind: 'gray', label: 'Low' },
  };
  const v = map[severity] || { kind: 'gray' as const, label: severity };
  return <Badge kind={v.kind}>{v.label}</Badge>;
}

export function StatCard({ label, value, meta, tone }: { label: string; value: string; meta?: React.ReactNode; tone?: string }) {
  return (
    <div className="stat-card">
      <div className="stat-label">
        <span>{label}</span>
        {tone && <span style={{ width: 8, height: 8, borderRadius: 99, background: tone }} />}
      </div>
      <div className="stat-value">{value}</div>
      {meta && <div className="stat-meta">{meta}</div>}
    </div>
  );
}

export function Empty({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="empty-state">
      <div className="empty-title">{title}</div>
      {detail && <div>{detail}</div>}
    </div>
  );
}

export function Panel({ title, sub, actions, children, noBody }: { title: string; sub?: string; actions?: React.ReactNode; children: React.ReactNode; noBody?: boolean }) {
  return (
    <div className="panel">
      <div className="panel-header">
        <div>
          <div className="panel-title">{title}</div>
          {sub && <div className="panel-sub">{sub}</div>}
        </div>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
      {noBody ? children : <div className="panel-body">{children}</div>}
    </div>
  );
}

export function formatCents(cents: number | null | undefined, currency = 'USD') {
  const n = Number(cents || 0) / 100;
  try { return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n); } catch { return `${currency} ${n.toFixed(2)}`; }
}

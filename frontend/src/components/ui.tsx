'use client';

import React, { useEffect, useRef } from 'react';

export type BadgeKind = 'gray' | 'blue' | 'cyan' | 'purple' | 'green' | 'amber' | 'red' | 'orange';

export function Badge({ kind, children }: { kind: BadgeKind; children: React.ReactNode }) {
  return <span className={`badge badge-${kind}`}>{children}</span>;
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { kind: BadgeKind; label: string }> = {
    pending: { kind: 'amber', label: 'Pending' },
    approved: { kind: 'blue', label: 'Approved' },
    scheduled: { kind: 'purple', label: 'Scheduled' },
    paid: { kind: 'green', label: 'Paid' },
    disputed: { kind: 'red', label: 'Disputed' },
    void: { kind: 'gray', label: 'Void' },
    open: { kind: 'blue', label: 'Open' },
    acknowledged: { kind: 'purple', label: 'Acknowledged' },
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
  return (
    <Badge kind={v.kind}>
      <span className="dot" aria-hidden="true" />
      {v.label}
    </Badge>
  );
}

export function SeverityBadge({ severity }: { severity: string }) {
  const map: Record<string, { kind: BadgeKind; label: string }> = {
    critical: { kind: 'red', label: 'Critical' },
    high: { kind: 'orange', label: 'High' },
    medium: { kind: 'amber', label: 'Medium' },
    low: { kind: 'gray', label: 'Low' },
  };
  const v = map[severity] || { kind: 'gray' as const, label: severity };
  return <Badge kind={v.kind}>{v.label}</Badge>;
}

export function PageHeader({
  title,
  subtitle,
  actions,
  back,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  back?: React.ReactNode;
}) {
  return (
    <div className="page-header">
      <div style={{ minWidth: 0 }}>
        {back}
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function StatCard({
  label,
  value,
  meta,
  tone,
}: {
  label: string;
  value: string | number;
  meta?: React.ReactNode;
  tone?: string;
}) {
  return (
    <div className="stat-card">
      <div className="stat-label">
        <span>{label}</span>
        {tone && <span style={{ width: 8, height: 8, borderRadius: 99, background: tone }} aria-hidden="true" />}
      </div>
      <div className="stat-value" style={tone ? { color: tone } : undefined}>
        {value}
      </div>
      {meta && <div className="stat-meta">{meta}</div>}
    </div>
  );
}

export function Empty({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state" role="status">
      <div className="empty-title">{title}</div>
      {detail && <div className="empty-text">{detail}</div>}
      {action && <div style={{ marginTop: 16 }}>{action}</div>}
    </div>
  );
}

export function ErrorBanner({
  title,
  message,
  detail,
  actions,
}: {
  title?: string;
  message: string;
  detail?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div
      className="error-banner"
      role="alert"
      style={
        actions
          ? { display: 'flex', gap: 12, alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap' }
          : undefined
      }
    >
      <div style={{ flex: 1, minWidth: 200 }}>
        {title && <div style={{ fontWeight: 600, marginBottom: 2 }}>{title}</div>}
        <div>{message}</div>
        {detail && <div className="error-banner-detail">{detail}</div>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

export function Panel({
  title,
  sub,
  actions,
  children,
  noBody,
}: {
  title: string;
  sub?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  noBody?: boolean;
}) {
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

export function Tabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel = 'Filter options',
}: {
  items: { value: T; label: string; count?: number }[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel?: string;
}) {
  return (
    <div className="tabs" role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`tab-btn${active ? ' active' : ''}`}
            onClick={() => onChange(item.value)}
          >
            {item.label}
            {typeof item.count === 'number' && (
              <span className="tabular muted" style={{ marginLeft: 6, fontSize: 12 }}>
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Tooltip({ text, children }: { text: string; children: React.ReactNode }) {
  return (
    <span className="tooltip-wrap">
      {children}
      <span className="tooltip-bubble" role="tooltip">
        {text}
      </span>
    </span>
  );
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  size = 'md',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'md' | 'lg';
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
      <div className={`modal${size === 'lg' ? ' modal-lg' : ''}`} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2 className="modal-title">{title}</h2>
          <button
            ref={closeRef}
            type="button"
            className="btn-icon"
            onClick={onClose}
            aria-label="Close dialog"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      open={open}
      title={title}
      onClose={busy ? () => undefined : onCancel}
      footer={
        <>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${danger ? 'btn-danger' : 'btn-primary'} btn-sm`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </>
      }
    >
      <div>{message}</div>
    </Modal>
  );
}

export function BarChart({
  data,
}: {
  data: { label: string; value: number; color: string }[];
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div>
      <div className="chart-bars" role="img" aria-label="Distribution bar chart">
        {data.map((d) => {
          const pct = d.value > 0 ? Math.max(10, Math.round((d.value / max) * 100)) : 3;
          return (
            <div key={d.label} className="chart-bar-col" title={`${d.label}: ${d.value}`}>
              <span className="chart-bar-val">{d.value}</span>
              <div className="chart-bar-track">
                <div
                  className="chart-bar-fill"
                  style={{
                    height: `${pct}%`,
                    background: d.value > 0 ? d.color : 'rgba(148, 163, 184, 0.14)',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div className="chart-bar-labels">
        {data.map((d) => (
          <div key={d.label} className="chart-bar-label">
            {d.label}
          </div>
        ))}
      </div>
    </div>
  );
}

export function HorizontalBars({
  data,
}: {
  data: { label: string; value: number; color: string }[];
}) {
  const total = Math.max(1, data.reduce((sum, d) => sum + d.value, 0));
  return (
    <div className="hbars">
      {data.map((d) => {
        const pct = Math.round((d.value / total) * 100);
        return (
          <div key={d.label}>
            <div className="hbar-head">
              <span style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>{d.label}</span>
              <span className="tabular muted">
                {d.value} ({pct}%)
              </span>
            </div>
            <div className="hbar-track">
              <div
                className="hbar-fill"
                style={{
                  width: `${d.value > 0 ? Math.max(4, pct) : 0}%`,
                  background: d.color,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Skeleton({
  height = 16,
  width = '100%',
  radius,
  style,
}: {
  height?: number | string;
  width?: number | string;
  radius?: number | string;
  style?: React.CSSProperties;
}) {
  return (
    <span
      className="skeleton"
      aria-hidden="true"
      style={{
        height,
        width,
        borderRadius: radius,
        ...style,
      }}
    />
  );
}

export function TableSkeleton({ rows = 5, label = 'Loading items' }: { rows?: number; label?: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton-row">
          <Skeleton height={15} width={`${58 + ((i * 13) % 30)}%`} />
          <Skeleton height={22} width={84} radius={999} />
          <Skeleton height={14} width={112} />
          <Skeleton height={14} width={64} style={{ marginLeft: 'auto' }} />
        </div>
      ))}
    </div>
  );
}

export function StatGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="ticket-kpis" role="status" aria-busy="true" aria-label="Loading metrics">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="stat-card">
          <Skeleton height={13} width={78} style={{ marginBottom: 14 }} />
          <Skeleton height={30} width={56} style={{ marginBottom: 10 }} />
          <Skeleton height={12} width={112} />
        </div>
      ))}
    </div>
  );
}

export function DetailSkeleton({ label = 'Loading details' }: { label?: string }) {
  return (
    <div className="panel" role="status" aria-busy="true" aria-label={label}>
      <div className="panel-header">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10, width: '100%', maxWidth: 420 }}>
          <Skeleton height={14} width={96} />
          <Skeleton height={24} width="70%" />
          <Skeleton height={14} width="45%" />
        </div>
      </div>
      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <Skeleton height={14} width="92%" />
        <Skeleton height={14} width="84%" />
        <Skeleton height={14} width="68%" />
        <Skeleton height={160} width="100%" style={{ marginTop: 8 }} />
      </div>
    </div>
  );
}

export function formatCents(cents: number | null | undefined, currency = 'USD') {
  const n = Number(cents || 0) / 100;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
}

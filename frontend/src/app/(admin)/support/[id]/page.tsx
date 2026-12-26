'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, fmtDateTime, API_URL, getToken, initials } from '@/lib/api';
import { Badge, DetailSkeleton, ErrorBanner, Modal } from '@/components/ui';
import type { ProjectSummary } from '@/lib/projects';
import {
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  combineHoursMinutes,
  formatBytes,
  formatDuration,
  isTicketOverdue,
  parseTags,
  priorityTone,
  splitMinutes,
  statusTone,
  type TicketDetailResponse,
  type TicketPriority,
  type TicketStatus,
} from '@/lib/tickets';

type Agent = { id: string; name: string; email: string; role: string };

const MAX_FILES = 5;
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,application/pdf,.png,.jpg,.jpeg,.gif,.webp,.pdf';

const STATUS_DOT_COLOR: Record<TicketStatus, string> = {
  Open: '#22c55e',
  'In Progress': '#f59e0b',
  Resolved: '#22c55e',
  Closed: '#94a3b8',
};

export default function SupportTicketDetailPage() {
  const params = useParams<{ id: string }>();
  const ticketId = params?.id;

  const [data, setData] = useState<TicketDetailResponse | null>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [isInternal, setIsInternal] = useState(false);
  const [sending, setSending] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingTime, setSavingTime] = useState(false);
  const [saveMsg, setSaveMsg] = useState('');
  const [copiedId, setCopiedId] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [convertOpen, setConvertOpen] = useState(false);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [targetProjectId, setTargetProjectId] = useState('');
  const [converting, setConverting] = useState(false);

  const [status, setStatus] = useState<TicketStatus>('Open');
  const [priority, setPriority] = useState<TicketPriority>('Medium');
  const [assignedTo, setAssignedTo] = useState<string>('');
  const [estHours, setEstHours] = useState('');
  const [estMins, setEstMins] = useState('');
  const [compHours, setCompHours] = useState('');
  const [compMins, setCompMins] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [tagChips, setTagChips] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');

  const replyRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!ticketId) return;
    setLoading(true);
    setError('');
    try {
      const res = await api<TicketDetailResponse>(`/tickets/${ticketId}`);
      setData(res);
      setStatus(res.item.status);
      setPriority(res.item.priority);
      setAssignedTo(res.item.assignedTo || '');
      const est = splitMinutes(res.item.estimatedMinutes);
      const comp = splitMinutes(res.item.completionMinutes);
      setEstHours(est.hours);
      setEstMins(est.mins);
      setCompHours(comp.hours);
      setCompMins(comp.mins);
      setDueDate(res.item.dueDate || '');
      setTagChips(parseTags(res.item.tags));
      if (res.permissions.canManage) {
        const meta = await api<{ agents: Agent[] }>('/tickets/meta');
        setAgents(meta.agents || []);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load ticket');
    } finally {
      setLoading(false);
    }
  }, [ticketId]);

  useEffect(() => {
    void load();
  }, [load]);

  function addTag(raw: string) {
    const cleaned = raw.trim().replace(/,+$/, '').trim();
    if (!cleaned) return;
    setTagChips((prev) => {
      if (prev.includes(cleaned) || prev.length >= 10) return prev;
      return [...prev, cleaned];
    });
    setTagInput('');
  }

  function removeTag(tag: string) {
    setTagChips((prev) => prev.filter((t) => t !== tag));
  }

  function insertFormat(before: string, after = '') {
    const el = replyRef.current;
    if (!el) return;
    const start = el.selectionStart ?? message.length;
    const end = el.selectionEnd ?? message.length;
    const selected = message.slice(start, end);
    const next = message.slice(0, start) + before + selected + after + message.slice(end);
    setMessage(next);
    window.setTimeout(() => {
      el.focus();
      const cursor = start + before.length + selected.length;
      el.setSelectionRange(cursor, cursor);
    }, 0);
  }

  async function copyInternalId(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  }

  async function submitComment(e: React.FormEvent) {
    e.preventDefault();
    if (!ticketId || !message.trim()) return;
    setSending(true);
    setError('');
    try {
      const res = await api<{ item: TicketDetailResponse['comments'][number] }>(`/tickets/${ticketId}/comments`, {
        method: 'POST',
        body: { message: message.trim(), isInternal: data?.permissions.canManage ? isInternal : false },
      });
      setData((prev) => (prev ? { ...prev, comments: [...prev.comments, res.item] } : prev));
      setMessage('');
      setIsInternal(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to send comment');
    } finally {
      setSending(false);
    }
  }

  async function saveAdminChanges() {
    if (!ticketId || !data?.permissions.canManage) return;
    setSaving(true);
    setSaveMsg('');
    setError('');
    try {
      await api(`/tickets/${ticketId}`, {
        method: 'PATCH',
        body: {
          status,
          priority,
          assignedTo: assignedTo || null,
        },
      });
      setSaveMsg('Ticket updated.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to update ticket');
    } finally {
      setSaving(false);
    }
  }

  async function saveTimeAndSchedule() {
    if (!ticketId) return;
    const pendingTag = tagInput.trim().replace(/,+$/, '').trim();
    const finalTags = pendingTag && !tagChips.includes(pendingTag)
      ? [...tagChips, pendingTag].slice(0, 10)
      : tagChips;
    setSavingTime(true);
    setSaveMsg('');
    setError('');
    try {
      await api(`/tickets/${ticketId}`, {
        method: 'PATCH',
        body: {
          estimatedMinutes: combineHoursMinutes(estHours, estMins),
          completionMinutes: combineHoursMinutes(compHours, compMins),
          dueDate: dueDate.trim() || null,
          tags: finalTags.length ? finalTags.join(', ') : null,
        },
      });
      setTagInput('');
      setSaveMsg('Time & schedule saved.');
      await load();
    } catch (err: any) {
      setError(err?.message || 'Failed to update time & schedule');
    } finally {
      setSavingTime(false);
    }
  }

  async function uploadAttachments(fileList: FileList | File[]) {
    if (!ticketId || !data) return;
    const picked = Array.from(fileList);
    if (picked.length === 0) return;

    const remaining = MAX_FILES - data.attachments.length;
    if (remaining <= 0) {
      setError(`This ticket already has the maximum of ${MAX_FILES} attachments.`);
      return;
    }
    if (picked.length > remaining) {
      setError(`You can upload up to ${remaining} more file${remaining === 1 ? '' : 's'}.`);
      return;
    }
    for (const f of picked) {
      if (f.size > MAX_FILE_SIZE) {
        setError(`"${f.name}" is larger than 5MB.`);
        return;
      }
    }

    setUploadingFiles(true);
    setError('');
    setSaveMsg('');
    try {
      const form = new FormData();
      for (const f of picked) form.append('attachments', f);
      const token = getToken();
      const res = await fetch(`${API_URL}/tickets/${ticketId}/attachments`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: form,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body?.error?.message || 'Failed to upload attachments');
      }
      const added = (body?.items || []) as TicketDetailResponse['attachments'];
      setData((prev) => (prev ? { ...prev, attachments: [...prev.attachments, ...added] } : prev));
      setSaveMsg(`Uploaded ${added.length} file${added.length === 1 ? '' : 's'}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to upload attachments');
    } finally {
      setUploadingFiles(false);
    }
  }

  async function openConvertModal() {
    setConvertOpen(true);
    if (projects.length === 0) {
      try {
        const res = await api<{ items: ProjectSummary[] }>('/projects');
        setProjects(res.items || []);
        if (res.items?.length) setTargetProjectId(res.items[0].id);
      } catch (err: any) {
        setError(err?.message || 'Could not load projects');
      }
    }
  }

  async function convertToTask() {
    if (!ticketId || !targetProjectId) return;
    setConverting(true);
    setError('');
    try {
      const res = await api<{ item: { code: string; projectId: string } }>(
        `/tickets/${ticketId}/convert-to-task`,
        { method: 'POST', body: { projectId: targetProjectId } }
      );
      setConvertOpen(false);
      setSaveMsg(`Converted to task ${res.item.code}.`);
    } catch (err: any) {
      setError(err?.message || 'Failed to convert ticket to task');
    } finally {
      setConverting(false);
    }
  }

  async function openAttachment(attachmentId: string, name: string) {
    if (!ticketId) return;
    try {
      const token = getToken();
      const res = await fetch(`${API_URL}/tickets/${ticketId}/attachments/${attachmentId}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error?.message || 'Failed to download attachment');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      setError(err?.message || 'Failed to download attachment');
    }
  }

  if (loading) {
    return (
      <div className="stack">
        <DetailSkeleton label="Loading ticket" />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="stack">
        <ErrorBanner
          title="Could not load ticket"
          message={error}
          actions={
            <>
              <button className="btn btn-primary btn-sm" onClick={() => void load()}>
                Retry
              </button>
              <Link href="/support" className="btn btn-sm">
                Back to tickets
              </Link>
            </>
          }
        />
      </div>
    );
  }

  if (!data) return null;
  const { item, attachments, comments, permissions } = data;
  const overdue = isTicketOverdue(item.dueDate, item.status);
  const hasTime = item.estimatedMinutes != null || item.completionMinutes != null;
  const progressPct =
    item.estimatedMinutes && item.estimatedMinutes > 0
      ? Math.min(100, Math.round(((item.completionMinutes || 0) / item.estimatedMinutes) * 100))
      : item.completionMinutes
        ? 100
        : 0;
  const overEstimate =
    item.estimatedMinutes != null &&
    item.completionMinutes != null &&
    item.completionMinutes > item.estimatedMinutes;

  return (
    <div className="stack">
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <Link href="/support" className="back-link">
            ← Back to tickets
          </Link>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="page-title tabular">{item.ticketNumber}</h1>
            <Badge kind={item.status === 'Open' ? 'green' : statusTone(item.status)}>
              <span className="dot" aria-hidden="true" />
              {item.status}
            </Badge>
            <Badge kind={priorityTone(item.priority)}>{item.priority}</Badge>
            {overdue && (
              <Badge kind="red">
                <span className="dot" aria-hidden="true" />
                Overdue
              </Badge>
            )}
          </div>
          <p className="page-subtitle" style={{ marginTop: 4 }}>{item.subject}</p>
        </div>
        {permissions.canManage && (
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void openConvertModal()}>
            Convert to task
          </button>
        )}
      </div>

      {error && <ErrorBanner message={error} />}
      {saveMsg && <div className="success-banner" role="status">{saveMsg}</div>}

      <div className="ticket-split">
        <div className="stack">
          <div className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Ticket details</div>
                <div className="panel-sub tabular" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <span>Created {fmtDateTime(item.createdAt)}</span>
                  <span aria-hidden="true">·</span>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                  <span>Last updated {fmtDateTime(item.updatedAt)}</span>
                </div>
              </div>
            </div>
            <div className="panel-body">
              <div className="td-meta-grid">
                <div className="td-meta-item">
                  <span className="td-meta-label">Requester</span>
                  <div className="td-requester">
                    <span className="td-avatar-teal" aria-hidden="true">{initials(item.createdByName)}</span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>{item.createdByName}</div>
                      <div className="small muted">{item.createdByEmail}</div>
                    </div>
                  </div>
                </div>

                <div className="td-meta-item">
                  <span className="td-meta-label">Category</span>
                  <div className="td-icon-row">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text-soft)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z" />
                      <line x1="7" y1="7" x2="7.01" y2="7" />
                    </svg>
                    <span>{item.category}</span>
                  </div>
                </div>

                <div className="td-meta-item">
                  <span className="td-meta-label">Priority</span>
                  <div>
                    <Badge kind={priorityTone(item.priority)}>{item.priority}</Badge>
                  </div>
                </div>

                <div className="td-meta-item">
                  <span className="td-meta-label">Status</span>
                  <div>
                    <Badge kind={item.status === 'Open' ? 'green' : statusTone(item.status)}>{item.status}</Badge>
                  </div>
                </div>

                <div className="td-meta-item">
                  <span className="td-meta-label">Assigned to</span>
                  <div className="td-icon-row">
                    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="var(--text-soft)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
                      <circle cx="12" cy="7" r="4" />
                    </svg>
                    <span style={{ color: item.assignee?.name || item.assigneeName ? 'var(--text)' : 'var(--text-muted)' }}>
                      {item.assignee?.name || item.assigneeName || 'Unassigned'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="ticket-prop-divider" />

              <div>
                <div className="label" style={{ marginBottom: 8, fontSize: 13 }}>Description</div>
                <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.65, color: 'var(--text-secondary)', fontSize: 14 }}>
                  {item.description}
                </div>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-muted)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
                </svg>
                <div>
                  <div className="panel-title">Attachments</div>
                  <div className="panel-sub tabular" style={{ marginTop: 0 }}>
                    {attachments.length} file{attachments.length === 1 ? '' : 's'}
                  </div>
                </div>
              </div>
              {permissions.canComment && attachments.length < MAX_FILES && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingFiles}
                >
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" />
                  </svg>
                  {uploadingFiles ? 'Uploading…' : 'Upload file'}
                </button>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPT}
                multiple
                hidden
                onChange={(e) => {
                  if (e.target.files) void uploadAttachments(e.target.files);
                  e.currentTarget.value = '';
                }}
              />
            </div>
            <div className="panel-body">
              {attachments.length === 0 ? (
                <button
                  type="button"
                  className={`td-empty-dashed${dragOver ? ' dragover' : ''}`}
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploadingFiles || !permissions.canComment}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragOver(false);
                    if (e.dataTransfer.files?.length) void uploadAttachments(e.dataTransfer.files);
                  }}
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" />
                  </svg>
                  <span>
                    {uploadingFiles
                      ? 'Uploading…'
                      : 'Click to upload or drop files here (PNG, JPG, GIF, WEBP, PDF · max 5MB)'}
                  </span>
                </button>
              ) : (
                <div className="ticket-attachments">
                  {attachments.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      className="ticket-attachment"
                      onClick={() => void openAttachment(a.id, a.originalName)}
                      title={a.originalName}
                    >
                      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48" />
                      </svg>
                      <span style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 500 }}>
                        {a.originalName}
                      </span>
                      <span className="muted tabular small">{formatBytes(a.sizeBytes)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Conversation</div>
                <div className="panel-sub">
                  {permissions.canManage
                    ? 'Internal notes are visible only to admins and agents.'
                    : 'Replies are visible to you and the support team.'}
                </div>
              </div>
            </div>
            <div className="panel-body">
              {comments.length === 0 ? (
                <div className="muted" style={{ fontSize: 13.5, marginBottom: permissions.canComment ? 16 : 0 }}>
                  No replies yet.
                </div>
              ) : (
                <div className="ticket-thread" style={{ marginBottom: permissions.canComment ? 20 : 0 }}>
                  {comments.map((c) => (
                    <div key={c.id} className={`ticket-comment${c.isInternal ? ' internal' : ''}`}>
                      <div className="ticket-comment-head">
                        <div>
                          <div className="ticket-comment-author">{c.authorName}</div>
                          <div className="ticket-comment-meta">
                            <span>{c.authorRole}</span>
                            <span aria-hidden="true">·</span>
                            <span>{fmtDateTime(c.createdAt)}</span>
                          </div>
                        </div>
                        {c.isInternal && <Badge kind="amber">Internal note</Badge>}
                      </div>
                      <div className="ticket-comment-body">{c.message}</div>
                    </div>
                  ))}
                </div>
              )}

              {permissions.canComment && (
                <form
                  onSubmit={submitComment}
                  className="ticket-compose"
                  style={{
                    borderTop: comments.length ? '1px solid var(--line-subtle)' : undefined,
                    paddingTop: comments.length ? 18 : 0,
                  }}
                >
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="reply">Reply</label>
                    <div className="td-reply-box">
                      <div className="td-reply-toolbar" role="toolbar" aria-label="Reply formatting">
                        <button type="button" className="td-reply-tool" title="Bold" onClick={() => insertFormat('**', '**')}>B</button>
                        <button type="button" className="td-reply-tool" title="Italic" style={{ fontStyle: 'italic' }} onClick={() => insertFormat('*', '*')}>I</button>
                        <button type="button" className="td-reply-tool" title="Link" onClick={() => insertFormat('[', '](https://)')}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <path d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" />
                            <path d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" />
                          </svg>
                        </button>
                        <span className="td-reply-sep" aria-hidden="true" />
                        <button type="button" className="td-reply-tool" title="Bullet list" onClick={() => insertFormat('\n- ')}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                            <line x1="9" y1="6" x2="20" y2="6" /><line x1="9" y1="12" x2="20" y2="12" /><line x1="9" y1="18" x2="20" y2="18" />
                            <circle cx="4" cy="6" r="1" fill="currentColor" /><circle cx="4" cy="12" r="1" fill="currentColor" /><circle cx="4" cy="18" r="1" fill="currentColor" />
                          </svg>
                        </button>
                        <button type="button" className="td-reply-tool" title="Code" onClick={() => insertFormat('`', '`')}>
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <polyline points="16 18 22 12 16 6" /><polyline points="8 6 2 12 8 18" />
                          </svg>
                        </button>
                      </div>
                      <textarea
                        ref={replyRef}
                        id="reply"
                        className="td-reply-textarea"
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder={permissions.canManage ? 'Write a reply or internal note…' : 'Write a reply…'}
                        maxLength={5000}
                      />
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                    {permissions.canManage ? (
                      <label className="checkbox-row">
                        <input
                          type="checkbox"
                          checked={isInternal}
                          onChange={(e) => setIsInternal(e.target.checked)}
                        />
                        <span>Internal note (admins/agents only)</span>
                      </label>
                    ) : (
                      <span />
                    )}
                    <button type="submit" className="btn btn-primary" disabled={sending || !message.trim()}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="22" y1="2" x2="11" y2="13" />
                        <polygon points="22 2 15 22 11 13 2 9 22 2" />
                      </svg>
                      {sending ? 'Sending…' : isInternal ? 'Add internal note' : 'Send reply'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>

        <div className="ticket-side-stack">
          {permissions.canManage && (
            <div className="panel">
              <div className="panel-header">
                <div>
                  <div className="panel-title">Manage ticket</div>
                  <div className="panel-sub">Update status, priority, or assignee.</div>
                </div>
              </div>
              <div className="panel-body">
                <div className="ticket-prop-section">
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="manage-status">Status</label>
                    <div className="td-select-dot-wrap">
                      <span className="td-select-dot" style={{ background: STATUS_DOT_COLOR[status] }} aria-hidden="true" />
                      <select
                        id="manage-status"
                        className="select"
                        style={{ paddingLeft: 26 }}
                        value={status}
                        onChange={(e) => setStatus(e.target.value as TicketStatus)}
                      >
                        {TICKET_STATUSES.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="manage-priority">Priority</label>
                    <select
                      id="manage-priority"
                      className="select"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as TicketPriority)}
                    >
                      {TICKET_PRIORITIES.map((p) => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="manage-assignee">Assignee</label>
                    <select
                      id="manage-assignee"
                      className="select"
                      value={assignedTo}
                      onChange={(e) => setAssignedTo(e.target.value)}
                    >
                      <option value="">Unassigned</option>
                      {agents.map((a) => (
                        <option key={a.id} value={a.id}>{a.name} ({a.role})</option>
                      ))}
                    </select>
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%', marginTop: 2 }}
                    onClick={() => void saveAdminChanges()}
                    disabled={saving}
                  >
                    {saving ? 'Saving…' : 'Save changes'}
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="panel">
            <div className="panel-header">
              <div>
                <div className="panel-title">Time &amp; schedule</div>
                <div className="panel-sub">Estimated vs. actual completion time and target date.</div>
              </div>
            </div>
            <div className="panel-body">
              <div className="ticket-prop-section">
                {hasTime && (
                  <div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 6 }}>
                      <span className="muted">Time logged</span>
                      <span className="tabular" style={{ color: 'var(--text-secondary)', fontWeight: 500 }}>
                        {formatDuration(item.completionMinutes)} / {formatDuration(item.estimatedMinutes)}
                      </span>
                    </div>
                    <div className="progress">
                      <span
                        style={{
                          width: `${progressPct}%`,
                          background: overEstimate ? 'var(--danger)' : 'var(--brand)',
                        }}
                      />
                    </div>
                    {item.estimatedMinutes != null && item.completionMinutes != null && (
                      <div className="small tabular" style={{ marginTop: 6, color: overEstimate ? 'var(--danger-text)' : 'var(--text-soft)' }}>
                        {overEstimate
                          ? `Over estimate by ${formatDuration(item.completionMinutes - item.estimatedMinutes)}`
                          : item.completionMinutes < item.estimatedMinutes
                            ? `Under estimate by ${formatDuration(item.estimatedMinutes - item.completionMinutes)}`
                            : 'On estimate'}
                      </div>
                    )}
                  </div>
                )}

                <div className="td-time-row">
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="detail-est-hours">Estimated time</label>
                    <div className="td-time-pair">
                      <input
                        id="detail-est-hours"
                        className="input tabular"
                        type="number"
                        min={0}
                        max={999}
                        placeholder="Hrs"
                        aria-label="Estimated hours"
                        value={estHours}
                        onChange={(e) => setEstHours(e.target.value)}
                      />
                      <input
                        id="detail-est-mins"
                        className="input tabular"
                        type="number"
                        min={0}
                        max={59}
                        placeholder="Min"
                        aria-label="Estimated minutes"
                        value={estMins}
                        onChange={(e) => setEstMins(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="field" style={{ marginBottom: 0 }}>
                    <label htmlFor="detail-comp-hours">Completion time</label>
                    <div className="td-time-pair">
                      <input
                        id="detail-comp-hours"
                        className="input tabular"
                        type="number"
                        min={0}
                        max={999}
                        placeholder="Hrs"
                        aria-label="Completion hours"
                        value={compHours}
                        onChange={(e) => setCompHours(e.target.value)}
                      />
                      <input
                        id="detail-comp-mins"
                        className="input tabular"
                        type="number"
                        min={0}
                        max={59}
                        placeholder="Min"
                        aria-label="Completion minutes"
                        value={compMins}
                        onChange={(e) => setCompMins(e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="detail-due-date">Due date</label>
                  <input
                    id="detail-due-date"
                    className="input tabular"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </div>

                <div className="field" style={{ marginBottom: 0 }}>
                  <label htmlFor="detail-tags">Tags</label>
                  <div className="td-tags-input">
                    {tagChips.map((tag) => (
                      <span key={tag} className="td-tag-chip">
                        <span>{tag}</span>
                        <button
                          type="button"
                          className="td-tag-remove"
                          onClick={() => removeTag(tag)}
                          aria-label={`Remove tag ${tag}`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                    <input
                      id="detail-tags"
                      className="td-tag-raw"
                      value={tagInput}
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val.includes(',')) {
                          const parts = val.split(',');
                          parts.slice(0, -1).forEach((p) => addTag(p));
                          setTagInput(parts[parts.length - 1]);
                        } else {
                          setTagInput(val);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          addTag(tagInput);
                        } else if (e.key === 'Backspace' && !tagInput && tagChips.length > 0) {
                          setTagChips((prev) => prev.slice(0, -1));
                        }
                      }}
                      onBlur={() => {
                        if (tagInput.trim()) addTag(tagInput);
                      }}
                      placeholder={tagChips.length === 0 ? 'Add tags…' : ''}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  className="btn btn-secondary"
                  style={{ width: '100%', marginTop: 2 }}
                  onClick={() => void saveTimeAndSchedule()}
                  disabled={savingTime}
                >
                  {savingTime ? 'Saving…' : 'Save time & schedule'}
                </button>
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-header">
              <div className="panel-title">Ticket info</div>
            </div>
            <div className="panel-body" style={{ paddingTop: 10, paddingBottom: 10 }}>
              <div className="ticket-meta-row">
                <span className="ticket-meta-key">Ticket ID</span>
                <span className="ticket-meta-val mono" style={{ fontWeight: 600 }}>{item.ticketNumber}</span>
              </div>
              <div className="ticket-meta-row">
                <span className="ticket-meta-key">Internal ID</span>
                <span className="ticket-meta-val" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <span className="mono" style={{ maxWidth: 168, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.id}>
                    {item.id}
                  </span>
                  <button
                    type="button"
                    className="td-copy-btn"
                    onClick={() => void copyInternalId(item.id)}
                    title={copiedId ? 'Copied!' : 'Copy internal ID'}
                    aria-label="Copy internal ID"
                  >
                    {copiedId ? (
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--ok-text)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    ) : (
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="9" y="9" width="13" height="13" rx="2" ry="2" />
                        <path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1" />
                      </svg>
                    )}
                  </button>
                </span>
              </div>
              <div className="ticket-meta-row">
                <span className="ticket-meta-key">Created</span>
                <span className="ticket-meta-val">{fmtDateTime(item.createdAt)}</span>
              </div>
              <div className="ticket-meta-row">
                <span className="ticket-meta-key">Updated</span>
                <span className="ticket-meta-val">{fmtDateTime(item.updatedAt)}</span>
              </div>
              <div className="ticket-meta-row">
                <span className="ticket-meta-key">Completed at</span>
                <span className="ticket-meta-val">{item.completedAt ? fmtDateTime(item.completedAt) : '—'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <Modal
        open={convertOpen}
        title="Convert ticket to task"
        onClose={() => setConvertOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConvertOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => void convertToTask()}
              disabled={converting || !targetProjectId}
            >
              {converting ? 'Converting…' : 'Create linked task'}
            </button>
          </>
        }
      >
        {projects.length === 0 ? (
          <div>
            <p className="muted" style={{ marginTop: 0 }}>No projects exist yet. Create one first to link this ticket.</p>
            <Link href="/projects" className="btn btn-primary btn-sm">Go to Projects</Link>
          </div>
        ) : (
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="convert-project">Target project</label>
            <select
              id="convert-project"
              className="select"
              value={targetProjectId}
              onChange={(e) => setTargetProjectId(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.keyPrefix} · {p.name}
                </option>
              ))}
            </select>
            <div className="field-hint">
              Copies title, description, priority, assignee, due date, and estimated/logged time into a new task linked to {item.ticketNumber}.
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

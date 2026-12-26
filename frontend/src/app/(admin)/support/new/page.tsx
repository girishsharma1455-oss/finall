'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { API_URL, getToken } from '@/lib/api';
import { ErrorBanner, PageHeader } from '@/components/ui';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  combineHoursMinutes,
  type TicketCategory,
  type TicketPriority,
} from '@/lib/tickets';

const MAX_FILES = 5;
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,application/pdf,.png,.jpg,.jpeg,.gif,.webp,.pdf';

export default function NewSupportTicketPage() {
  const router = useRouter();
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<TicketCategory>('General');
  const [priority, setPriority] = useState<TicketPriority>('Medium');
  const [description, setDescription] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [estHours, setEstHours] = useState('');
  const [estMins, setEstMins] = useState('');
  const [compHours, setCompHours] = useState('');
  const [compMins, setCompMins] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [tags, setTags] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  function onFilesChange(next: FileList | null) {
    const picked = Array.from(next || []);
    const merged = [...files, ...picked].slice(0, MAX_FILES);
    setFiles(merged);
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (subject.trim().length < 3) return setError('Subject must be at least 3 characters.');
    if (description.trim().length < 5) return setError('Description must be at least 5 characters.');
    if (files.length > MAX_FILES) return setError('You can upload up to 5 attachments.');
    for (const f of files) {
      if (f.size > MAX_FILE_SIZE) return setError(`"${f.name}" is larger than 5MB.`);
    }

    setSubmitting(true);
    try {
      const form = new FormData();
      form.append('subject', subject.trim());
      form.append('category', category);
      form.append('priority', priority);
      form.append('description', description.trim());
      const estimatedMinutes = combineHoursMinutes(estHours, estMins);
      const completionMinutes = combineHoursMinutes(compHours, compMins);
      if (estimatedMinutes !== null) form.append('estimatedMinutes', String(estimatedMinutes));
      if (completionMinutes !== null) form.append('completionMinutes', String(completionMinutes));
      if (dueDate.trim()) form.append('dueDate', dueDate.trim());
      if (tags.trim()) form.append('tags', tags.trim());
      for (const file of files) form.append('attachments', file);

      const token = getToken();
      const res = await fetch(`${API_URL}/tickets`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        body: form,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error?.message || 'Failed to create ticket');
      }
      const id = data?.item?.id;
      router.push(id ? `/support/${id}` : '/support');
    } catch (err: any) {
      setError(err?.message || 'Failed to create ticket');
      setSubmitting(false);
    }
  }

  return (
    <div className="stack">
      <PageHeader
        title="Create support ticket"
        subtitle="Describe the issue and our team will follow up in the ticket thread."
        back={
          <Link href="/support" className="back-link">
            ← Back to tickets
          </Link>
        }
      />

      <div className="panel" style={{ maxWidth: 820 }}>
        <div className="panel-header">
          <div>
            <div className="panel-title">Ticket details</div>
            <div className="panel-sub">Your account info is attached automatically.</div>
          </div>
        </div>
        <div className="panel-body">
          {error && (
            <div style={{ marginBottom: 16 }}>
              <ErrorBanner message={error} />
            </div>
          )}

          <form onSubmit={onSubmit}>
            <div className="field">
              <label htmlFor="subject">
                Subject <span style={{ color: 'var(--danger)' }} aria-hidden="true">*</span>
              </label>
              <input
                id="subject"
                className="input"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of the issue"
                maxLength={160}
                required
              />
            </div>

            <div className="form-row">
              <div className="field">
                <label htmlFor="category">Category</label>
                <select
                  id="category"
                  className="select"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TicketCategory)}
                >
                  {TICKET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="priority">Priority</label>
                <select
                  id="priority"
                  className="select"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TicketPriority)}
                >
                  {TICKET_PRIORITIES.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field">
              <label htmlFor="description">
                Description <span style={{ color: 'var(--danger)' }} aria-hidden="true">*</span>
              </label>
              <textarea
                id="description"
                className="input"
                style={{ minHeight: 160 }}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What happened? What did you expect? Include any steps to reproduce."
                maxLength={5000}
                required
              />
              <div className="field-hint">Include enough detail for someone else to understand and reproduce the issue.</div>
            </div>

            <div className="divider" style={{ margin: '20px 0' }} />

            <div style={{ marginBottom: 14 }}>
              <div className="label" style={{ fontSize: 14, color: 'var(--text)' }}>Time &amp; planning</div>
              <div className="field-hint">Optional estimates, logged completion time, target due date, and tags.</div>
            </div>

            <div className="form-row">
              <div className="field">
                <label htmlFor="est-hours">Estimated time</label>
                <div className="duration-grid">
                  <div className="input-unit-wrap">
                    <input
                      id="est-hours"
                      className="input tabular"
                      type="number"
                      min={0}
                      max={999}
                      placeholder="0"
                      aria-label="Estimated hours"
                      value={estHours}
                      onChange={(e) => setEstHours(e.target.value)}
                    />
                    <span className="input-unit-suffix">h</span>
                  </div>
                  <div className="input-unit-wrap">
                    <input
                      id="est-mins"
                      className="input tabular"
                      type="number"
                      min={0}
                      max={59}
                      placeholder="0"
                      aria-label="Estimated minutes"
                      value={estMins}
                      onChange={(e) => setEstMins(e.target.value)}
                    />
                    <span className="input-unit-suffix">m</span>
                  </div>
                </div>
              </div>
              <div className="field">
                <label htmlFor="comp-hours">Completion time</label>
                <div className="duration-grid">
                  <div className="input-unit-wrap">
                    <input
                      id="comp-hours"
                      className="input tabular"
                      type="number"
                      min={0}
                      max={999}
                      placeholder="0"
                      aria-label="Completion hours"
                      value={compHours}
                      onChange={(e) => setCompHours(e.target.value)}
                    />
                    <span className="input-unit-suffix">h</span>
                  </div>
                  <div className="input-unit-wrap">
                    <input
                      id="comp-mins"
                      className="input tabular"
                      type="number"
                      min={0}
                      max={59}
                      placeholder="0"
                      aria-label="Completion minutes"
                      value={compMins}
                      onChange={(e) => setCompMins(e.target.value)}
                    />
                    <span className="input-unit-suffix">m</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="form-row">
              <div className="field">
                <label htmlFor="due-date">Due date</label>
                <input
                  id="due-date"
                  className="input tabular"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="tags">Tags</label>
                <input
                  id="tags"
                  className="input"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="e.g. billing, ui, regression"
                  maxLength={200}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="attachments">Attachments (images or PDFs)</label>
              <input
                id="attachments"
                className="file-input"
                type="file"
                accept={ACCEPT}
                multiple
                onChange={(e) => {
                  onFilesChange(e.target.files);
                  e.currentTarget.value = '';
                }}
              />
              <div className="field-hint">Up to 5 files, 5MB each. Allowed: PNG, JPG, GIF, WEBP, PDF.</div>
              {files.length > 0 && (
                <div className="selected-files">
                  {files.map((f, i) => (
                    <div key={`${f.name}-${i}`} className="selected-file">
                      <span>{f.name} ({Math.max(1, Math.round(f.size / 1024))} KB)</span>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeFile(i)}>
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="page-actions" style={{ marginTop: 24 }}>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Submitting…' : 'Submit ticket'}
              </button>
              <Link href="/support" className="btn btn-secondary">
                Cancel
              </Link>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

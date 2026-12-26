'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { api } from '@/lib/api';
import { Badge, ErrorBanner, PageHeader, Panel } from '@/components/ui';
import { TICKET_CATEGORIES, TICKET_PRIORITIES, type TicketCategory, type TicketPriority } from '@/lib/tickets';

type ContactChannel = { key: string; label: string; email: string; sla: string };
type ContactInfoResponse = { smtpConfigured: boolean; channels: ContactChannel[] };
type SendResponse = {
  ok: boolean;
  deliveryMode: string;
  ticket: { id: string; ticketNumber: string } | null;
  mailtoUrl: string;
  gmailUrl: string;
};

const FALLBACK_CHANNELS: ContactChannel[] = [
  { key: 'support', label: 'Support', email: 'support@finall.app', sla: 'Within 1 business day' },
  { key: 'sales', label: 'Sales & Billing', email: 'sales@finall.app', sla: 'Within 4 business hours' },
  { key: 'security', label: 'Security', email: 'security@finall.app', sla: 'Within 2 hours' },
];

export default function ContactPage() {
  const [channels, setChannels] = useState<ContactChannel[]>(FALLBACK_CHANNELS);
  const [smtpConfigured, setSmtpConfigured] = useState(false);

  const [to, setTo] = useState('support@finall.app');
  const [cc, setCc] = useState('');
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<TicketCategory>('General');
  const [priority, setPriority] = useState<TicketPriority>('Medium');
  const [message, setMessage] = useState('');
  const [createTicket, setCreateTicket] = useState(true);

  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [lastResult, setLastResult] = useState<SendResponse | null>(null);

  useEffect(() => {
    api<ContactInfoResponse>('/contact/info')
      .then((res) => {
        if (res.channels?.length) {
          setChannels(res.channels);
          setTo(res.channels[0].email);
        }
        setSmtpConfigured(Boolean(res.smtpConfigured));
      })
      .catch(() => {
        // Keep safe defaults
      });
  }, []);

  const liveMailto = useMemo(() => {
    const params = new URLSearchParams();
    if (cc.trim()) params.set('cc', cc.trim());
    if (subject.trim()) params.set('subject', subject.trim());
    if (message.trim()) params.set('body', message.trim());
    const qs = params.toString().replace(/\+/g, '%20');
    return `mailto:${encodeURIComponent(to.trim() || 'support@finall.app')}${qs ? `?${qs}` : ''}`;
  }, [to, cc, subject, message]);

  const liveGmail = useMemo(() => {
    const params = new URLSearchParams();
    params.set('view', 'cm');
    params.set('fs', '1');
    params.set('to', to.trim() || 'support@finall.app');
    if (cc.trim()) params.set('cc', cc.trim());
    if (subject.trim()) params.set('su', subject.trim());
    if (message.trim()) params.set('body', message.trim());
    return `https://mail.google.com/mail/?${params.toString()}`;
  }, [to, cc, subject, message]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSending(true);
    try {
      const res = await api<SendResponse>('/contact/send', {
        method: 'POST',
        body: {
          to: to.trim(),
          cc: cc.trim(),
          subject: subject.trim(),
          message: message.trim(),
          category,
          priority,
          createTicket,
        },
      });
      setLastResult(res);
      setNotice(
        res.ticket
          ? `Saved as ${res.ticket.ticketNumber}. Use "Open in Mail App" or "Open in Gmail" below to send the email directly.`
          : 'Email draft ready. Use "Open in Mail App" or "Open in Gmail" below to send it.'
      );
    } catch (err: any) {
      setError(err?.message || 'Could not prepare email');
    } finally {
      setSending(false);
    }
  }

  function copyEmail(email: string) {
    void navigator.clipboard?.writeText(email);
    setNotice(`Copied ${email} to clipboard.`);
  }

  return (
    <div className="stack">
      <PageHeader
        title="Contact by mail"
        subtitle="Reach our team directly via email or log a tracked inquiry in Support."
        actions={
          <Link href="/support" className="btn btn-secondary">
            View tickets
          </Link>
        }
      />

      {error && <ErrorBanner message={error} />}

      {notice && (
        <div className="success-banner" role="status" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <span>{notice}</span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {lastResult?.ticket && (
              <Link href={`/support/${lastResult.ticket.id}`} className="btn btn-secondary btn-sm">
                Open {lastResult.ticket.ticketNumber}
              </Link>
            )}
            <a href={lastResult?.mailtoUrl || liveMailto} className="btn btn-primary btn-sm">
              Open in Mail App
            </a>
            <a href={lastResult?.gmailUrl || liveGmail} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
              Open in Gmail
            </a>
          </div>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.8fr) minmax(260px, 1fr)', gap: 16, alignItems: 'start' }}>
        <Panel
          title="Compose email"
          sub={
            smtpConfigured
              ? 'Send or hand off directly to your mail client.'
              : 'SMTP server is not configured locally — submitting logs a Support ticket and generates a ready-to-send Mail App / Gmail link.'
          }
        >
          <form onSubmit={handleSubmit} className="stack" style={{ gap: 14 }}>
            <div className="form-row" style={{ marginBottom: 0 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="contact-to">To</label>
                <input
                  id="contact-to"
                  type="email"
                  required
                  className="input"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  placeholder="support@finall.app"
                />
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="contact-cc">CC (optional)</label>
                <input
                  id="contact-cc"
                  type="email"
                  className="input"
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  placeholder="teammate@company.com"
                />
              </div>
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="contact-subject">Subject</label>
              <input
                id="contact-subject"
                required
                minLength={2}
                className="input"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="How can we help?"
              />
            </div>

            <div className="form-row" style={{ marginBottom: 0 }}>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="contact-cat">Category</label>
                <select id="contact-cat" className="select" value={category} onChange={(e) => setCategory(e.target.value as TicketCategory)}>
                  {TICKET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="contact-prio">Priority</label>
                <select id="contact-prio" className="select" value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)}>
                  {TICKET_PRIORITIES.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="contact-msg">Message</label>
              <textarea
                id="contact-msg"
                required
                minLength={5}
                rows={7}
                className="textarea"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Write your question, feedback, or request…"
              />
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text-secondary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={createTicket}
                onChange={(e) => setCreateTicket(e.target.checked)}
              />
              Also track this message as a Support ticket
            </label>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 4 }}>
              <button type="submit" className="btn btn-primary" disabled={sending}>
                {sending ? 'Preparing…' : createTicket ? 'Log ticket & prepare email' : 'Prepare email'}
              </button>
              <a href={liveMailto} className="btn btn-secondary">
                Send via Mail App
              </a>
              <a href={liveGmail} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
                Open in Gmail
              </a>
            </div>
          </form>
        </Panel>

        <div className="stack" style={{ gap: 16 }}>
          <Panel title="Direct email channels" sub="Click a channel to populate the recipient field.">
            <div className="stack" style={{ gap: 10 }}>
              {channels.map((ch) => (
                <div
                  key={ch.key}
                  style={{
                    padding: 12,
                    borderRadius: 10,
                    border: `1px solid ${to === ch.email ? 'var(--brand-border)' : 'var(--line)'}`,
                    background: to === ch.email ? 'var(--brand-soft)' : 'var(--bg-secondary)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <strong style={{ fontSize: 13.5, color: 'var(--text)' }}>{ch.label}</strong>
                    <Badge kind={ch.key === 'security' ? 'amber' : 'gray'}>{ch.sla}</Badge>
                  </div>
                  <div className="mono small" style={{ color: 'var(--accent-2-text)' }}>{ch.email}</div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setTo(ch.email)}>
                      Use email
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => copyEmail(ch.email)}>
                      Copy
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </Panel>

          <Panel title="Response targets" sub="Typical first-response windows by priority.">
            <div className="stack" style={{ gap: 8, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="muted">Urgent</span>
                <span className="tabular" style={{ color: 'var(--danger-text)', fontWeight: 500 }}>&lt; 2 hours</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="muted">High</span>
                <span className="tabular" style={{ color: 'var(--warn-text)', fontWeight: 500 }}>&lt; 8 hours</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span className="muted">Medium / Low</span>
                <span className="tabular muted">1 business day</span>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

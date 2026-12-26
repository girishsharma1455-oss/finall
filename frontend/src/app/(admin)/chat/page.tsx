'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, fmtDateTime, initials } from '@/lib/api';
import { Badge, ConfirmDialog, ErrorBanner, Modal } from '@/components/ui';
import {
  QUICK_EMOJIS,
  type ChannelType,
  type ChatChannel,
  type ChatContact,
  type ChatMemberRef,
  type ChatMessageItem,
  type ChatProjectRef,
} from '@/lib/chat';

type DrawerTab = 'thread' | 'tasks' | 'info';
type SidebarTab = 'channels' | 'chats' | 'groups';

export default function ChatPage() {
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [projects, setProjects] = useState<ChatProjectRef[]>([]);
  const [members, setMembers] = useState<ChatMemberRef[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string>('');
  const [channelQuery, setChannelQuery] = useState('');
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('channels');

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [channelTasks, setChannelTasks] = useState<Exclude<ChatMessageItem['linkedTask'], { redacted: true } | null>[]>([]);
  const [threadRoot, setThreadRoot] = useState<ChatMessageItem | null>(null);
  const [threadReplies, setThreadReplies] = useState<ChatMessageItem[]>([]);
  const [drawerTab, setDrawerTab] = useState<DrawerTab | null>(null);

  const [loadingChannels, setLoadingChannels] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Composer
  const [draft, setDraft] = useState('');
  const [priority, setPriority] = useState<'normal' | 'urgent'>('normal');
  const [sending, setSending] = useState(false);
  const [threadDraft, setThreadDraft] = useState('');
  const [sendingThread, setSendingThread] = useState(false);
  const [density, setDensity] = useState<'comfortable' | 'compact'>('comfortable');

  // Create channel modal
  const [newChnOpen, setNewChnOpen] = useState(false);
  const [newChnName, setNewChnName] = useState('');
  const [newChnType, setNewChnType] = useState<ChannelType>('public');
  const [newChnTopic, setNewChnTopic] = useState('');
  const [newChnProject, setNewChnProject] = useState('');
  const [creatingChn, setCreatingChn] = useState(false);

  // Convert to task modal
  const [convertTarget, setConvertTarget] = useState<ChatMessageItem | null>(null);
  const [convProjectId, setConvProjectId] = useState('');
  const [convTitle, setConvTitle] = useState('');
  const [convPriority, setConvPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('medium');
  const [convAssignee, setConvAssignee] = useState('');
  const [convDue, setConvDue] = useState('');
  const [converting, setConverting] = useState(false);

  // Delete confirm
  const [deleteTarget, setDeleteTarget] = useState<ChatMessageItem | null>(null);

  // Saved contacts by email ID
  const [contacts, setContacts] = useState<ChatContact[]>([]);
  const [contactOpen, setContactOpen] = useState(false);
  const [contactEmail, setContactEmail] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactNote, setContactNote] = useState('');
  const [savingContact, setSavingContact] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) || null,
    [channels, activeChannelId]
  );

  const loadChannels = useCallback(async () => {
    try {
      const res = await api<{ items: ChatChannel[]; projects: ChatProjectRef[]; members: ChatMemberRef[] }>('/chat/channels');
      setChannels(res.items || []);
      setProjects(res.projects || []);
      setMembers(res.members || []);
      if (!activeChannelId && res.items?.length) {
        setActiveChannelId(res.items[0].id);
      }
      if (!convProjectId && res.projects?.length) {
        setConvProjectId(res.projects[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load channels');
    } finally {
      setLoadingChannels(false);
    }
  }, [activeChannelId, convProjectId]);

  const loadMessages = useCallback(async (chnId: string, silent = false) => {
    if (!chnId) return;
    if (!silent) setLoadingMsgs(true);
    try {
      const res = await api<{ items: ChatMessageItem[]; channelTasks: any[] }>(`/chat/channels/${chnId}/messages`);
      setMessages(res.items || []);
      setChannelTasks(res.channelTasks || []);
      if (res.items?.length) {
        const last = res.items[res.items.length - 1];
        void api(`/chat/channels/${chnId}/read`, {
          method: 'POST',
          body: { lastReadMessageId: last.id },
        }).catch(() => undefined);
      }
    } catch (err: any) {
      if (!silent) setError(err?.message || 'Failed to load messages');
    } finally {
      if (!silent) setLoadingMsgs(false);
    }
  }, []);

  const loadThread = useCallback(async (chnId: string, rootId: string) => {
    try {
      const res = await api<{ items: ChatMessageItem[] }>(
        `/chat/channels/${chnId}/messages?threadRootId=${encodeURIComponent(rootId)}`
      );
      setThreadReplies(res.items || []);
    } catch {
      // ignore transient poll errors
    }
  }, []);

  const loadContacts = useCallback(async () => {
    try {
      const res = await api<{ items: ChatContact[] }>('/chat/contacts');
      setContacts(res.items || []);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    void loadChannels();
    void loadContacts();
  }, [loadChannels, loadContacts]);

  useEffect(() => {
    if (!activeChannelId) return;
    setThreadRoot(null);
    setThreadReplies([]);
    void loadMessages(activeChannelId);
  }, [activeChannelId, loadMessages]);

  // Lightweight polling for live feel (zero extra dependencies)
  useEffect(() => {
    if (!activeChannelId) return;
    const t = window.setInterval(() => {
      void loadMessages(activeChannelId, true);
      if (threadRoot) void loadThread(activeChannelId, threadRoot.id);
    }, 4500);
    return () => window.clearInterval(t);
  }, [activeChannelId, threadRoot, loadMessages, loadThread]);

  async function sendMessage(e?: React.FormEvent) {
    e?.preventDefault();
    if (!activeChannelId || !draft.trim() || sending) return;
    const text = draft.trim();
    const nonce = `nonce:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`;
    setDraft('');
    setSending(true);
    setError('');
    try {
      const res = await api<{ item: ChatMessageItem }>(`/chat/channels/${activeChannelId}/messages`, {
        method: 'POST',
        body: { content: text, priority, clientNonce: nonce },
      });
      setMessages((prev) => [...prev.filter((m) => m.id !== res.item.id), res.item]);
      setPriority('normal');
      window.setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 30);
    } catch (err: any) {
      setError(err?.message || 'Failed to send message');
      setDraft(text);
    } finally {
      setSending(false);
    }
  }

  async function sendThreadReply(e?: React.FormEvent) {
    e?.preventDefault();
    if (!activeChannelId || !threadRoot || !threadDraft.trim() || sendingThread) return;
    const text = threadDraft.trim();
    setThreadDraft('');
    setSendingThread(true);
    try {
      const res = await api<{ item: ChatMessageItem }>(`/chat/channels/${activeChannelId}/messages`, {
        method: 'POST',
        body: {
          content: text,
          threadRootId: threadRoot.id,
          clientNonce: `tn:${Date.now()}:${Math.random().toString(36).slice(2, 7)}`,
        },
      });
      setThreadReplies((prev) => [...prev, res.item]);
      setMessages((prev) => prev.map((m) => (m.id === threadRoot.id ? { ...m, replyCount: m.replyCount + 1 } : m)));
    } catch (err: any) {
      setError(err?.message || 'Failed to send reply');
      setThreadDraft(text);
    } finally {
      setSendingThread(false);
    }
  }

  async function toggleReaction(msgId: string, emoji: string) {
    try {
      const res = await api<{ reactions: Record<string, string[]> }>(`/chat/messages/${msgId}/reactions`, {
        method: 'POST',
        body: { emoji },
      });
      setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, reactions: res.reactions } : m)));
      setThreadReplies((prev) => prev.map((m) => (m.id === msgId ? { ...m, reactions: res.reactions } : m)));
    } catch {
      // ignore
    }
  }

  async function createChannel(e: React.FormEvent) {
    e.preventDefault();
    if (!newChnName.trim()) return;
    setCreatingChn(true);
    setError('');
    try {
      const res = await api<{ item: ChatChannel }>('/chat/channels', {
        method: 'POST',
        body: {
          name: newChnName.trim(),
          type: newChnType,
          topic: newChnTopic.trim() || undefined,
          linkedProjectId: newChnProject || null,
        },
      });
      setNewChnOpen(false);
      setNewChnName('');
      setNewChnTopic('');
      setNewChnProject('');
      await loadChannels();
      setSidebarTab(newChnType === 'dm' ? 'chats' : newChnType === 'group' ? 'groups' : 'channels');
      setActiveChannelId(res.item.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to create channel');
    } finally {
      setCreatingChn(false);
    }
  }

  function openConvert(msg: ChatMessageItem) {
    setConvertTarget(msg);
    setConvTitle(msg.content.split('\n')[0].slice(0, 140));
    setConvProjectId(activeChannel?.linkedProjectId || projects[0]?.id || '');
    setConvPriority(msg.priority === 'urgent' ? 'urgent' : 'medium');
    setConvAssignee('');
    setConvDue('');
  }

  async function convertMessageToTask() {
    if (!convertTarget || !convProjectId) return;
    setConverting(true);
    setError('');
    try {
      const res = await api<{ task: { code: string; title: string } }>(`/chat/messages/${convertTarget.id}/convert-to-task`, {
        method: 'POST',
        body: {
          projectId: convProjectId,
          title: convTitle.trim() || undefined,
          priority: convPriority,
          assigneeId: convAssignee || null,
          dueDate: convDue || null,
        },
      });
      setConvertTarget(null);
      setNotice(`Converted to task ${res.task.code} and posted live card in thread.`);
      if (activeChannelId) {
        await loadMessages(activeChannelId, true);
        setThreadRoot(convertTarget);
        setDrawerTab('thread');
        await loadThread(activeChannelId, convertTarget.id);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to convert message to task');
    } finally {
      setConverting(false);
    }
  }

  async function saveContact(e: React.FormEvent) {
    e.preventDefault();
    if (!contactEmail.trim()) return;
    setSavingContact(true);
    setError('');
    try {
      const res = await api<{ item: ChatContact }>('/chat/contacts', {
        method: 'POST',
        body: {
          email: contactEmail.trim(),
          name: contactName.trim(),
          note: contactNote.trim(),
        },
      });
      setContactOpen(false);
      setContactEmail('');
      setContactName('');
      setContactNote('');
      setNotice(`Saved contact ${res.item.name} (${res.item.email}).`);
      await loadContacts();
    } catch (err: any) {
      setError(err?.message || 'Failed to save contact');
    } finally {
      setSavingContact(false);
    }
  }

  async function removeContact(contactId: string) {
    try {
      await api(`/chat/contacts/${contactId}`, { method: 'DELETE' });
      setContacts((prev) => prev.filter((c) => c.id !== contactId));
    } catch (err: any) {
      setError(err?.message || 'Failed to remove contact');
    }
  }

  async function startChatWithContact(contact: ChatContact) {
    setError('');
    try {
      const res = await api<{ item: ChatChannel }>(`/chat/contacts/${contact.id}/start-chat`, {
        method: 'POST',
      });
      await loadChannels();
      setSidebarTab('chats');
      setActiveChannelId(res.item.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to open chat');
    }
  }

  async function confirmDeleteMessage() {
    if (!deleteTarget) return;
    try {
      await api(`/chat/messages/${deleteTarget.id}`, { method: 'DELETE' });
      setMessages((prev) => prev.map((m) => (m.id === deleteTarget.id ? { ...m, content: 'Message deleted', deletedAt: new Date().toISOString() } : m)));
      setThreadReplies((prev) => prev.map((m) => (m.id === deleteTarget.id ? { ...m, content: 'Message deleted', deletedAt: new Date().toISOString() } : m)));
      setDeleteTarget(null);
    } catch (err: any) {
      setError(err?.message || 'Failed to delete message');
    }
  }

  const filteredChannels = useMemo(() => {
    const q = channelQuery.trim().toLowerCase();
    return channels.filter((c) => !q || c.name.toLowerCase().includes(q));
  }, [channels, channelQuery]);

  const channelItems = filteredChannels.filter((c) => c.type !== 'dm' && c.type !== 'group');
  const chatItems = filteredChannels.filter((c) => c.type === 'dm');
  const groupItems = filteredChannels.filter((c) => c.type === 'group');
  const visibleItems =
    sidebarTab === 'channels' ? channelItems : sidebarTab === 'chats' ? chatItems : groupItems;

  function openNewForTab() {
    setNewChnType(sidebarTab === 'chats' ? 'dm' : sidebarTab === 'groups' ? 'group' : 'public');
    setNewChnOpen(true);
  }

  function renderMessage(m: ChatMessageItem, inThread = false) {
    const isDeleted = !!m.deletedAt;
    const pad = density === 'compact' ? '6px 12px' : '12px 16px';
    return (
      <div
        key={m.id}
        style={{
          padding: pad,
          borderRadius: 8,
          display: 'flex',
          gap: 12,
          alignItems: 'flex-start',
          background: m.priority === 'urgent' && !isDeleted ? 'rgba(239, 68, 68, 0.05)' : undefined,
          borderLeft: m.priority === 'urgent' && !isDeleted ? '2px solid var(--danger)' : '2px solid transparent',
        }}
      >
        <div className="avatar avatar-sm" aria-hidden="true" style={{ marginTop: 2 }}>
          {initials(m.senderName)}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--text)' }}>{m.senderName}</span>
            <span className="small soft tabular">{fmtDateTime(m.createdAt)}</span>
            {m.editedAt && !isDeleted && <span className="small soft">(edited)</span>}
            {m.priority === 'urgent' && !isDeleted && (
              <Badge kind="red">
                URGENT · {m.readByCount ?? 0}/{m.totalMembers ?? 1} read
              </Badge>
            )}
          </div>

          <div
            style={{
              marginTop: 4,
              fontSize: 14,
              lineHeight: 1.55,
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              color: isDeleted ? 'var(--text-soft)' : 'var(--text-secondary)',
              fontStyle: isDeleted ? 'italic' : 'normal',
            }}
          >
            {m.content}
          </div>

          {m.linkedTask && (
            <div style={{ marginTop: 8 }}>
              {'redacted' in m.linkedTask ? (
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '8px 12px', borderRadius: 8, border: '1px solid var(--line)', background: 'var(--bg-secondary)', fontSize: 12.5, color: 'var(--text-muted)' }}>
                  <Badge kind="gray">Restricted</Badge>
                  <span>Private project task</span>
                </div>
              ) : (
                <Link
                  href={`/projects/${m.linkedTask.projectId}`}
                  style={{
                    display: 'inline-flex',
                    flexDirection: 'column',
                    gap: 4,
                    padding: '10px 14px',
                    minWidth: 240,
                    maxWidth: 380,
                    borderRadius: 8,
                    border: '1px solid var(--brand-border)',
                    background: 'var(--bg-panel)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <span className="mono" style={{ color: 'var(--brand-text)', fontWeight: 600 }}>{m.linkedTask.code}</span>
                    <Badge kind={m.linkedTask.status === 'done' ? 'green' : 'purple'}>{m.linkedTask.status}</Badge>
                  </div>
                  <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>{m.linkedTask.title}</div>
                  <div className="small muted tabular" style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                    <span>{m.linkedTask.assigneeName || 'Unassigned'}</span>
                    <span>{m.linkedTask.dueDate || '—'}</span>
                  </div>
                </Link>
              )}
            </div>
          )}

          {Object.keys(m.reactions || {}).length > 0 && (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
              {Object.entries(m.reactions).map(([emoji, users]) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => void toggleReaction(m.id, emoji)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                    padding: '2px 8px',
                    borderRadius: 999,
                    border: '1px solid var(--line)',
                    background: 'var(--bg-elevated)',
                    fontSize: 12,
                    color: 'var(--text-secondary)',
                  }}
                >
                  <span>{emoji}</span>
                  <span className="tabular">{users.length}</span>
                </button>
              ))}
            </div>
          )}

          {!isDeleted && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
              {QUICK_EMOJIS.slice(0, 3).map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => void toggleReaction(m.id, em)}
                  style={{ padding: '2px 5px', borderRadius: 4, fontSize: 12, color: 'var(--text-soft)' }}
                  title={`React ${em}`}
                >
                  {em}
                </button>
              ))}
              {!inThread && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ minHeight: 24, padding: '2px 7px', fontSize: 11.5 }}
                  onClick={() => {
                    setThreadRoot(m);
                    setDrawerTab('thread');
                    void loadThread(m.channelId, m.id);
                  }}
                >
                  {m.replyCount > 0 ? `${m.replyCount} repl${m.replyCount === 1 ? 'y' : 'ies'}` : 'Reply'}
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ minHeight: 24, padding: '2px 7px', fontSize: 11.5, color: 'var(--brand-text)' }}
                onClick={() => openConvert(m)}
              >
                Convert to task
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ minHeight: 24, padding: '2px 7px', fontSize: 11.5, color: 'var(--danger-text)' }}
                onClick={() => setDeleteTarget(m)}
              >
                Delete
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, height: 'calc(100vh - 116px)', minHeight: 560 }}>
      {error && <ErrorBanner message={error} />}
      {notice && (
        <div className="success-banner" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }} role="status">
          <span>{notice}</span>
          <button type="button" className="btn btn-ghost btn-sm" style={{ minHeight: 22, padding: '2px 6px' }} onClick={() => setNotice('')}>Dismiss</button>
        </div>
      )}

      {/* 3-Pane Chat Shell */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'grid',
          gridTemplateColumns: drawerTab ? '230px minmax(0, 1fr) 330px' : '230px minmax(0, 1fr)',
          border: '1px solid var(--line)',
          borderRadius: 12,
          overflow: 'hidden',
          background: 'var(--bg-panel)',
        }}
      >
        {/* Left Sidebar */}
        <aside style={{ borderRight: '1px solid var(--line-subtle)', background: 'var(--bg-secondary)', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          <div style={{ padding: 12, borderBottom: '1px solid var(--line-subtle)', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13.5, fontWeight: 700, color: 'var(--text)' }}>Chat</span>
              <button type="button" className="btn btn-secondary btn-sm" style={{ minHeight: 26, padding: '2px 8px' }} onClick={openNewForTab}>
                + New
              </button>
            </div>
            <div role="tablist" aria-label="Chat sections" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4, background: 'var(--bg)', padding: 3, borderRadius: 8, border: '1px solid var(--line)' }}>
              {(
                [
                  { id: 'channels', label: 'Channels', count: channelItems.length },
                  { id: 'chats', label: 'Chats', count: chatItems.length },
                  { id: 'groups', label: 'Groups', count: groupItems.length },
                ] as const
              ).map((tab) => {
                const active = sidebarTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSidebarTab(tab.id)}
                    style={{
                      padding: '5px 4px',
                      borderRadius: 6,
                      fontSize: 11.5,
                      fontWeight: active ? 600 : 500,
                      color: active ? '#ddd6fe' : 'var(--text-soft)',
                      background: active ? 'var(--brand-soft)' : 'transparent',
                      border: active ? '1px solid var(--brand-border)' : '1px solid transparent',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <input
              type="search"
              className="input"
              placeholder={
                sidebarTab === 'channels'
                  ? 'Filter channels…'
                  : sidebarTab === 'chats'
                    ? 'Filter chats…'
                    : 'Filter groups…'
              }
              value={channelQuery}
              onChange={(e) => setChannelQuery(e.target.value)}
              style={{ minHeight: 32, fontSize: 12.5, padding: '5px 10px' }}
            />
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: 8 }}>
            <div className="cmd-group-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>{sidebarTab === 'channels' ? 'Channels' : sidebarTab === 'chats' ? 'Chats' : 'Groups'}</span>
              <span className="tabular">{visibleItems.length}</span>
            </div>
            {loadingChannels ? (
              <div className="small muted" style={{ padding: '6px 10px' }}>Loading…</div>
            ) : visibleItems.length === 0 ? (
              <div style={{ padding: '14px 10px', textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 8, alignItems: 'center' }}>
                <span className="small muted">
                  {sidebarTab === 'channels'
                    ? 'No channels yet.'
                    : sidebarTab === 'chats'
                      ? 'No direct chats yet.'
                      : 'No groups yet.'}
                </span>
                <button type="button" className="btn btn-secondary btn-sm" onClick={openNewForTab}>
                  + New {sidebarTab === 'channels' ? 'channel' : sidebarTab === 'chats' ? 'chat' : 'group'}
                </button>
              </div>
            ) : (
              visibleItems.map((c) => {
                const active = c.id === activeChannelId;
                const prefix = c.type === 'dm' ? '@ ' : c.type === 'group' ? '◈ ' : c.type === 'private' ? '🔒 ' : '# ';
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`cmd-item${active ? ' selected' : ''}`}
                    onClick={() => setActiveChannelId(c.id)}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {prefix}{c.name}
                    </span>
                    {c.linkedProjectId && <Badge kind="purple">prj</Badge>}
                  </button>
                );
              })
            )}

            {sidebarTab === 'chats' && (
              <div style={{ marginTop: 14, borderTop: '1px solid var(--line-subtle)', paddingTop: 10 }}>
                <div className="cmd-group-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span>Saved contacts</span>
                  <button
                    type="button"
                    onClick={() => setContactOpen(true)}
                    style={{ fontSize: 11, color: 'var(--brand-text)', fontWeight: 600 }}
                  >
                    + Save mail
                  </button>
                </div>
                {contacts.length === 0 ? (
                  <div className="small muted" style={{ padding: '6px 8px' }}>
                    Save any contact by email ID to message them quickly.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {contacts
                      .filter((c) => {
                        const q = channelQuery.trim().toLowerCase();
                        return !q || c.name.toLowerCase().includes(q) || c.email.toLowerCase().includes(q);
                      })
                      .map((ct) => (
                        <div
                          key={ct.id}
                          style={{
                            padding: '7px 8px',
                            borderRadius: 8,
                            border: '1px solid var(--line)',
                            background: 'var(--bg-panel)',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 4,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {ct.name}
                            </span>
                            {ct.isMember && <Badge kind="green">Team</Badge>}
                          </div>
                          <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-soft)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {ct.email}
                          </span>
                          <div style={{ display: 'flex', gap: 4, marginTop: 2 }}>
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              style={{ minHeight: 22, padding: '1px 7px', fontSize: 10.5 }}
                              onClick={() => void startChatWithContact(ct)}
                            >
                              Chat
                            </button>
                            <a
                              href={`mailto:${encodeURIComponent(ct.email)}`}
                              className="btn btn-ghost btn-sm"
                              style={{ minHeight: 22, padding: '1px 7px', fontSize: 10.5 }}
                            >
                              Mail
                            </a>
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ minHeight: 22, padding: '1px 6px', fontSize: 10.5, marginLeft: 'auto', color: 'var(--danger-text)' }}
                              onClick={() => void removeContact(ct.id)}
                              title="Remove contact"
                            >
                              ×
                            </button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Center Message Stream */}
        <section style={{ display: 'flex', flexDirection: 'column', minHeight: 0, minWidth: 0 }}>
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--line-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--text)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span>
                  {activeChannel
                    ? `${activeChannel.type === 'dm' ? '@ ' : activeChannel.type === 'group' ? '◈ ' : activeChannel.type === 'private' ? '🔒 ' : '# '}${activeChannel.name}`
                    : 'Select a conversation'}
                </span>
                {activeChannel?.type === 'dm' && <Badge kind="gray">Chat</Badge>}
                {activeChannel?.type === 'group' && <Badge kind="purple">Group</Badge>}
              </div>
              {activeChannel?.topic && (
                <div className="small muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {activeChannel.topic}
                </div>
              )}
            </div>
            <div className="page-actions">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))}
              >
                {density === 'comfortable' ? 'Compact' : 'Comfortable'}
              </button>
              <button
                type="button"
                className={`btn btn-sm ${drawerTab === 'tasks' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setDrawerTab((t) => (t === 'tasks' ? null : 'tasks'))}
              >
                Tasks ({channelTasks.length})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${drawerTab === 'info' ? 'btn-primary' : 'btn-secondary'}`}
                onClick={() => setDrawerTab((t) => (t === 'info' ? null : 'info'))}
              >
                Info
              </button>
            </div>
          </div>

          <div style={{ flex: 1, overflowY: 'auto', padding: '12px 10px', display: 'flex', flexDirection: 'column', gap: density === 'compact' ? 2 : 6 }}>
            {loadingMsgs ? (
              <div className="empty-state"><div className="empty-title">Loading messages…</div></div>
            ) : messages.length === 0 ? (
              <div className="empty-state">
                <div className="empty-title">No messages yet in #{activeChannel?.name}</div>
                <div className="empty-text">Start the conversation below. Any message can be converted into a live project task.</div>
              </div>
            ) : (
              messages.map((m) => renderMessage(m))
            )}
            <div ref={endRef} />
          </div>

          {/* Composer */}
          <form onSubmit={sendMessage} style={{ padding: '10px 14px', borderTop: '1px solid var(--line-subtle)', background: 'var(--bg-secondary)' }}>
            <div className="td-reply-box">
              <textarea
                className="td-reply-textarea"
                style={{ minHeight: 58 }}
                placeholder={activeChannel ? `Message #${activeChannel.name}… (Enter to send, Shift+Enter for newline)` : 'Select a channel…'}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, gap: 8 }}>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={priority === 'urgent'}
                  onChange={(e) => setPriority(e.target.checked ? 'urgent' : 'normal')}
                />
                <span>Mark Urgent (read receipts)</span>
              </label>
              <button type="submit" className="btn btn-primary btn-sm" disabled={sending || !draft.trim() || !activeChannelId}>
                {sending ? 'Sending…' : 'Send'}
              </button>
            </div>
          </form>
        </section>

        {/* Right Contextual Drawer */}
        {drawerTab && (
          <aside style={{ borderLeft: '1px solid var(--line-subtle)', background: 'var(--bg-secondary)', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
            <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--line-subtle)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text)' }}>
                {drawerTab === 'thread' ? 'Thread' : drawerTab === 'tasks' ? 'Channel Tasks' : 'Channel Info'}
              </span>
              <button type="button" className="btn-icon" style={{ width: 28, height: 28, minHeight: 28 }} onClick={() => setDrawerTab(null)} aria-label="Close drawer">
                ×
              </button>
            </div>

            {drawerTab === 'thread' && threadRoot && (
              <>
                <div style={{ flex: 1, overflowY: 'auto', padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {renderMessage(threadRoot, true)}
                  <div className="divider" />
                  {threadReplies.length === 0 ? (
                    <div className="small muted" style={{ padding: '8px 12px' }}>No replies yet.</div>
                  ) : (
                    threadReplies.map((r) => renderMessage(r, true))
                  )}
                </div>
                <form onSubmit={sendThreadReply} style={{ padding: 10, borderTop: '1px solid var(--line-subtle)' }}>
                  <input
                    className="input"
                    style={{ minHeight: 36, fontSize: 13 }}
                    placeholder="Reply in thread…"
                    value={threadDraft}
                    onChange={(e) => setThreadDraft(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary btn-sm" style={{ width: '100%', marginTop: 8 }} disabled={sendingThread || !threadDraft.trim()}>
                    {sendingThread ? 'Sending…' : 'Reply'}
                  </button>
                </form>
              </>
            )}

            {drawerTab === 'tasks' && (
              <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {!activeChannel?.linkedProjectId ? (
                  <div className="small muted">Link this channel to a Project to view its live tasks here.</div>
                ) : channelTasks.length === 0 ? (
                  <div className="small muted">No tasks in the linked project yet.</div>
                ) : (
                  channelTasks.map((t) => (
                    <Link
                      key={t.id}
                      href={`/projects/${t.projectId}`}
                      className="quick-card"
                      style={{ padding: 10, gap: 4 }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span className="mono muted">{t.code}</span>
                        <Badge kind={t.status === 'done' ? 'green' : 'purple'}>{t.status}</Badge>
                      </div>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{t.title}</div>
                    </Link>
                  ))
                )}
              </div>
            )}

            {drawerTab === 'info' && (
              <div style={{ flex: 1, overflowY: 'auto', padding: 14, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="ticket-meta-row">
                  <span className="ticket-meta-key">Type</span>
                  <span className="ticket-meta-val">{activeChannel?.type}</span>
                </div>
                <div className="ticket-meta-row">
                  <span className="ticket-meta-key">Members</span>
                  <span className="ticket-meta-val tabular">{members.length}</span>
                </div>
                <div className="divider" />
                <div className="label" style={{ fontSize: 12 }}>Workspace members</div>
                {members.map((m) => (
                  <div key={m.id} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="avatar avatar-sm">{initials(m.name)}</span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text)' }}>{m.name}</div>
                      <div className="small soft">{m.role}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Create Channel Modal */}
      <Modal
        open={newChnOpen}
        title="Create channel"
        onClose={() => setNewChnOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setNewChnOpen(false)}>Cancel</button>
            <button type="submit" form="new-chn-form" className="btn btn-primary btn-sm" disabled={creatingChn}>
              {creatingChn ? 'Creating…' : 'Create channel'}
            </button>
          </>
        }
      >
        <form id="new-chn-form" onSubmit={createChannel}>
          <div className="form-row">
            <div className="field">
              <label htmlFor="chn-name">{newChnType === 'dm' ? 'Chat name' : newChnType === 'group' ? 'Group name' : 'Channel name'}</label>
              <input id="chn-name" className="input" placeholder={newChnType === 'dm' ? 'e.g. alex' : newChnType === 'group' ? 'design-squad' : 'checkout-revamp'} value={newChnName} onChange={(e) => setNewChnName(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="chn-type">Type</label>
              <select id="chn-type" className="select" value={newChnType} onChange={(e) => setNewChnType(e.target.value as ChannelType)}>
                <option value="public">Channel (Public)</option>
                <option value="private">Channel (Private)</option>
                <option value="project_linked">Channel (Project linked)</option>
                <option value="dm">Chat (Direct Message)</option>
                <option value="group">Group</option>
              </select>
            </div>
          </div>
          <div className="field">
            <label htmlFor="chn-project">Linked project (optional)</label>
            <select id="chn-project" className="select" value={newChnProject} onChange={(e) => setNewChnProject(e.target.value)}>
              <option value="">None</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.keyPrefix} · {p.name}</option>
              ))}
            </select>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="chn-topic">Topic</label>
            <input id="chn-topic" className="input" placeholder="What is this channel for?" value={newChnTopic} onChange={(e) => setNewChnTopic(e.target.value)} />
          </div>
        </form>
      </Modal>

      {/* Convert Message to Task Modal */}
      <Modal
        open={convertTarget !== null}
        title="Convert message to task"
        onClose={() => setConvertTarget(null)}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConvertTarget(null)}>Cancel</button>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void convertMessageToTask()} disabled={converting || !convProjectId}>
              {converting ? 'Converting…' : 'Create linked task'}
            </button>
          </>
        }
      >
        {projects.length === 0 ? (
          <div>
            <p className="muted">Create a project first to convert messages into tasks.</p>
            <Link href="/projects" className="btn btn-primary btn-sm">Go to Projects</Link>
          </div>
        ) : (
          <div className="stack" style={{ gap: 12 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="cm-title">Task title</label>
              <input id="cm-title" className="input" value={convTitle} onChange={(e) => setConvTitle(e.target.value)} />
            </div>
            <div className="form-row" style={{ marginBottom: 0 }}>
              <div className="field">
                <label htmlFor="cm-proj">Project</label>
                <select id="cm-proj" className="select" value={convProjectId} onChange={(e) => setConvProjectId(e.target.value)}>
                  {projects.map((p) => <option key={p.id} value={p.id}>{p.keyPrefix} · {p.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="cm-prio">Priority</label>
                <select id="cm-prio" className="select" value={convPriority} onChange={(e) => setConvPriority(e.target.value as any)}>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>
            <div className="form-row" style={{ marginBottom: 0 }}>
              <div className="field">
                <label htmlFor="cm-assignee">Assignee</label>
                <select id="cm-assignee" className="select" value={convAssignee} onChange={(e) => setConvAssignee(e.target.value)}>
                  <option value="">Unassigned</option>
                  {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </div>
              <div className="field">
                <label htmlFor="cm-due">Due date</label>
                <input id="cm-due" className="input tabular" type="date" value={convDue} onChange={(e) => setConvDue(e.target.value)} />
              </div>
            </div>
            <div className="field-hint">Posts a live synced task card as a reply inside the message thread.</div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Delete message?"
        message="This soft-deletes the message in chat. Any tasks already created from it will remain intact."
        confirmLabel="Delete"
        danger
        onConfirm={() => void confirmDeleteMessage()}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Save Contact by Email ID Modal */}
      <Modal
        open={contactOpen}
        title="Save contact by email ID"
        onClose={() => setContactOpen(false)}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setContactOpen(false)}>Cancel</button>
            <button type="submit" form="save-contact-form" className="btn btn-primary btn-sm" disabled={savingContact || !contactEmail.trim()}>
              {savingContact ? 'Saving…' : 'Save contact'}
            </button>
          </>
        }
      >
        <form id="save-contact-form" onSubmit={saveContact} className="stack" style={{ gap: 12 }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="cnt-email">Email ID</label>
            <input
              id="cnt-email"
              type="email"
              required
              className="input"
              placeholder="alex@company.com"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
            />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="cnt-name">Display name (optional)</label>
            <input
              id="cnt-name"
              className="input"
              placeholder="Alex Sharma"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
            />
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="cnt-note">Note (optional)</label>
            <input
              id="cnt-note"
              className="input"
              placeholder="Client, Vendor, Engineering Lead…"
              value={contactNote}
              onChange={(e) => setContactNote(e.target.value)}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}

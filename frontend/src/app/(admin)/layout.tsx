'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, clearToken, fmtDateTime, getToken, initials } from '@/lib/api';
import { Badge, Skeleton } from '@/components/ui';
import type { TicketListResponse } from '@/lib/tickets';

type User = { id: string; name: string; email: string; role: string };
type Tenant = { id: string; name: string; slug: string; plan: string };
type DocListItem = { id: string; title: string; type: 'RICH_TEXT' | 'SPREADSHEET'; updatedAt: string };

const NAV: { href: string; label: string; icon: string; exact?: boolean }[] = [
  {
    href: '/',
    label: 'Dashboard',
    exact: true,
    icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6',
  },
  {
    href: '/projects',
    label: 'Projects',
    icon: 'M4 5a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1V5zm10 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1V5zM4 15a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1H5a1 1 0 01-1-1v-4zm10 0a1 1 0 011-1h4a1 1 0 011 1v4a1 1 0 01-1 1h-4a1 1 0 01-1-1v-4z',
  },
  {
    href: '/whiteboards',
    label: 'Whiteboards',
    icon: 'M4 4h16v12H4V4zm4 16l4-4 4 4',
  },
  {
    href: '/chat',
    label: 'Chat',
    icon: 'M21 11.5a8.38 8.38 0 01-.9 3.8 8.5 8.5 0 01-7.6 4.7 8.38 8.38 0 01-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 01-.9-3.8 8.5 8.5 0 014.7-7.6 8.38 8.38 0 013.8-.9h.5a8.48 8.48 0 018 8v.5z',
  },
  {
    href: '/docs',
    label: 'Docs',
    icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z',
  },
  {
    href: '/support',
    label: 'Support',
    icon: 'M18.364 5.636a9 9 0 010 12.728M15.536 8.464a5 5 0 010 7.072M8 9h.01M12 9h.01M16 9h.01M9 17v-1a3 3 0 013-3h0a3 3 0 013 3v1',
  },
  {
    href: '/contact',
    label: 'Contact',
    icon: 'M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z',
  },
];

function Icon({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg
      className="nav-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

function buildBreadcrumbs(pathname: string): { label: string; href?: string }[] {
  const crumbs: { label: string; href?: string }[] = [{ label: 'Workspace', href: '/' }];
  if (pathname === '/') {
    crumbs.push({ label: 'Dashboard' });
    return crumbs;
  }
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] === 'projects') {
    crumbs.push({ label: 'Projects', href: parts.length > 1 ? '/projects' : undefined });
    if (parts[1]) crumbs.push({ label: 'Board' });
  } else if (parts[0] === 'whiteboards') {
    crumbs.push({ label: 'Whiteboards', href: parts.length > 1 ? '/whiteboards' : undefined });
    if (parts[1]) crumbs.push({ label: 'Canvas' });
  } else if (parts[0] === 'chat') {
    crumbs.push({ label: 'Chat' });
  } else if (parts[0] === 'docs') {
    crumbs.push({ label: 'Docs', href: parts.length > 1 ? '/docs' : undefined });
    if (parts[1]) crumbs.push({ label: 'Editor' });
  } else if (parts[0] === 'support') {
    crumbs.push({ label: 'Support', href: parts.length > 1 ? '/support' : undefined });
    if (parts[1] === 'new') crumbs.push({ label: 'New ticket' });
    else if (parts[1]) crumbs.push({ label: 'Ticket details' });
  } else if (parts[0] === 'contact') {
    crumbs.push({ label: 'Contact' });
  } else {
    crumbs.push({ label: parts[0] });
  }
  return crumbs;
}

const SIDEBAR_STORAGE_KEY = 'finall_sidebar_collapsed';

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [ready, setReady] = useState(false);

  const [navOpen, setNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const [recentDocs, setRecentDocs] = useState<DocListItem[]>([]);
  const [recentTickets, setRecentTickets] = useState<TicketListResponse['items']>([]);
  const [searchLoaded, setSearchLoaded] = useState(false);

  const cmdInputRef = useRef<HTMLInputElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1');
    } catch {
      // ignore storage errors
    }
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      router.replace('/login');
      return;
    }
    api<{ user: User; tenant: Tenant }>('/auth/me')
      .then((res) => {
        setUser(res.user);
        setTenant(res.tenant);
        setReady(true);
      })
      .catch(() => {
        clearToken();
        router.replace('/login');
      });
  }, [router]);

  const loadQuickItems = useCallback(async () => {
    try {
      const [docsRes, ticketsRes] = await Promise.allSettled([
        api<{ items: DocListItem[] }>('/docs'),
        api<TicketListResponse>('/tickets'),
      ]);
      if (docsRes.status === 'fulfilled') setRecentDocs(docsRes.value.items || []);
      if (ticketsRes.status === 'fulfilled') setRecentTickets(ticketsRes.value.items || []);
      setSearchLoaded(true);
    } catch {
      setSearchLoaded(true);
    }
  }, []);

  useEffect(() => {
    if ((cmdOpen || notifOpen) && !searchLoaded && ready) {
      void loadQuickItems();
    }
  }, [cmdOpen, notifOpen, searchLoaded, ready, loadQuickItems]);

  useEffect(() => {
    setNavOpen(false);
    setNotifOpen(false);
    setProfileOpen(false);
    setCmdOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
        setNotifOpen(false);
        setProfileOpen(false);
      } else if (e.key === 'Escape') {
        setNavOpen(false);
        setCmdOpen(false);
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (cmdOpen) {
      window.setTimeout(() => cmdInputRef.current?.focus(), 20);
    } else {
      setCmdQuery('');
    }
  }, [cmdOpen]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifOpen && notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
      if (profileOpen && profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [notifOpen, profileOpen]);

  function logout() {
    clearToken();
    router.push('/login');
  }

  const breadcrumbs = useMemo(() => buildBreadcrumbs(pathname), [pathname]);

  const cmdResults = useMemo(() => {
    const q = cmdQuery.trim().toLowerCase();
    const pages = [
      { id: 'nav-home', label: 'Dashboard', hint: 'Overview', href: '/' },
      { id: 'nav-projects', label: 'Projects', hint: 'Boards, sprints & dependencies', href: '/projects' },
      { id: 'nav-whiteboards', label: 'Whiteboards', hint: 'Infinite canvas & brainstorming', href: '/whiteboards' },
      { id: 'nav-chat', label: 'Chat', hint: 'Channels, threads & Convert to Task', href: '/chat' },
      { id: 'nav-docs', label: 'Docs', hint: 'All documents & spreadsheets', href: '/docs' },
      { id: 'nav-support', label: 'Support', hint: 'Tickets & requests', href: '/support' },
      { id: 'nav-new-ticket', label: 'Create support ticket', hint: 'Action', href: '/support/new' },
    ].filter((p) => !q || p.label.toLowerCase().includes(q) || p.hint.toLowerCase().includes(q));

    const docs = recentDocs
      .filter((d) => !q || (d.title || 'Untitled').toLowerCase().includes(q))
      .slice(0, 5)
      .map((d) => ({
        id: `doc-${d.id}`,
        label: d.title || 'Untitled',
        hint: d.type === 'SPREADSHEET' ? 'Spreadsheet' : 'Document',
        href: `/docs/${d.id}`,
      }));

    const tickets = recentTickets
      .filter(
        (t) =>
          !q ||
          t.subject.toLowerCase().includes(q) ||
          t.ticketNumber.toLowerCase().includes(q)
      )
      .slice(0, 5)
      .map((t) => ({
        id: `ticket-${t.id}`,
        label: `${t.ticketNumber} · ${t.subject}`,
        hint: t.status,
        href: `/support/${t.id}`,
      }));

    return { pages, docs, tickets };
  }, [cmdQuery, recentDocs, recentTickets]);

  const notifications = useMemo(() => {
    const items: { id: string; title: string; meta: string; href: string; kind: 'doc' | 'ticket' }[] = [];
    for (const t of recentTickets.slice(0, 3)) {
      items.push({
        id: `t-${t.id}`,
        title: `${t.ticketNumber}: ${t.subject}`,
        meta: `${t.status} · ${fmtDateTime(t.updatedAt)}`,
        href: `/support/${t.id}`,
        kind: 'ticket',
      });
    }
    for (const d of recentDocs.slice(0, 3)) {
      items.push({
        id: `d-${d.id}`,
        title: d.title || 'Untitled',
        meta: `Updated ${fmtDateTime(d.updatedAt)}`,
        href: `/docs/${d.id}`,
        kind: 'doc',
      });
    }
    return items.slice(0, 5);
  }, [recentDocs, recentTickets]);

  if (!ready) {
    return (
      <div className="app-shell" role="status" aria-busy="true" aria-label="Loading workspace">
        <aside className="sidebar" aria-hidden="true">
          <div className="sidebar-brand">
            <Skeleton height={30} width={30} radius={8} />
            <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <Skeleton height={14} width={72} />
              <Skeleton height={10} width={110} />
            </div>
          </div>
          <div style={{ padding: '20px 14px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Skeleton height={36} width="100%" />
            <Skeleton height={36} width="100%" />
            <Skeleton height={36} width="100%" />
          </div>
        </aside>
        <div className="main">
          <header className="topbar">
            <Skeleton height={16} width={160} />
            <Skeleton height={32} width={200} />
          </header>
          <main className="content">
            <Skeleton height={30} width={220} />
            <div className="stats-grid">
              <Skeleton height={116} width="100%" radius={10} />
              <Skeleton height={116} width="100%" radius={10} />
              <Skeleton height={116} width="100%" radius={10} />
              <Skeleton height={116} width="100%" radius={10} />
            </div>
            <Skeleton height={240} width="100%" radius={10} />
          </main>
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      {navOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setNavOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`sidebar${collapsed ? ' collapsed' : ''}${navOpen ? ' open' : ''}`}
        aria-label="Workspace navigation"
      >
        <div className="sidebar-brand">
          <img src="/brand/finall-mark.svg" alt="" className="brand-logo" width={30} height={30} />
          <div className="sidebar-brand-text" style={{ minWidth: 0 }}>
            <div className="brand-name">finall</div>
            <div className="brand-sub">{tenant?.name || 'Workspace'}</div>
          </div>
          <button
            type="button"
            className="btn-icon sidebar-close-btn"
            onClick={() => setNavOpen(false)}
            aria-label="Close navigation menu"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="sidebar-section">Workspace</div>
        <nav aria-label="Primary">
          <ul className="nav-list">
            {NAV.map((item) => {
              const active = item.exact
                ? pathname === item.href
                : pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className={`nav-link${active ? ' active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    title={collapsed ? item.label : undefined}
                  >
                    <Icon d={item.icon} />
                    <span className="nav-label">{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="sidebar-collapse-row">
          <button
            type="button"
            className="btn-icon"
            onClick={toggleCollapsed}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {collapsed ? (
                <path d="M9 18l6-6-6-6" />
              ) : (
                <path d="M15 18l-6-6 6-6" />
              )}
            </svg>
          </button>
        </div>

        <div className="sidebar-foot">
          <div className="user-card">
            <div className="avatar" aria-hidden="true" title={user?.name}>
              {initials(user?.name)}
            </div>
            <div className="user-meta">
              <div className="user-name">{user?.name}</div>
              <div className="user-email">{user?.email}</div>
            </div>
            <button
              type="button"
              className="btn-icon sidebar-logout"
              onClick={logout}
              title="Sign out"
              aria-label="Sign out"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />
              </svg>
            </button>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="btn-icon mobile-menu-btn"
              onClick={() => setNavOpen(true)}
              aria-label="Open navigation menu"
              aria-expanded={navOpen}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>

            <nav className="breadcrumbs" aria-label="Breadcrumb">
              {breadcrumbs.map((crumb, idx) => (
                <span key={`${crumb.label}-${idx}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  {idx > 0 && <span className="breadcrumb-sep" aria-hidden="true">/</span>}
                  {crumb.href ? (
                    <Link href={crumb.href} className="breadcrumb-link">
                      {crumb.label}
                    </Link>
                  ) : (
                    <span className="breadcrumb-current">{crumb.label}</span>
                  )}
                </span>
              ))}
            </nav>
          </div>

          <div className="topbar-right">
            <button
              type="button"
              className="search-trigger"
              onClick={() => setCmdOpen(true)}
              aria-label="Search workspace"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <path d="M21 21l-4.35-4.35" />
              </svg>
              <span className="search-trigger-label">Search…</span>
              <span className="kbd">Ctrl K</span>
            </button>

            <div className="popover-wrap" ref={notifRef}>
              <button
                type="button"
                className="btn-icon"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                aria-label="Notifications"
                aria-expanded={notifOpen}
              >
                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 01-3.46 0" />
                </svg>
                {notifications.length > 0 && <span className="notif-dot" aria-hidden="true" />}
              </button>

              {notifOpen && (
                <div className="popover" role="region" aria-label="Recent updates">
                  <div className="popover-head">
                    <span>Recent activity</span>
                    <Badge kind="purple">{notifications.length}</Badge>
                  </div>
                  <div className="popover-body">
                    {notifications.length === 0 ? (
                      <div style={{ padding: '20px 12px', textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
                        No recent updates yet.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <Link key={n.id} href={n.href} className="popover-item">
                          <span style={{ color: 'var(--text)', fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {n.title}
                          </span>
                          <span className="small soft tabular">{n.meta}</span>
                        </Link>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="popover-wrap" ref={profileRef}>
              <button
                type="button"
                className="profile-trigger"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                aria-label="User menu"
                aria-expanded={profileOpen}
              >
                <span className="avatar avatar-sm" aria-hidden="true">
                  {initials(user?.name)}
                </span>
                <span className="profile-trigger-name">{user?.name}</span>
              </button>

              {profileOpen && (
                <div className="popover popover-sm" role="menu">
                  <div style={{ padding: '12px 14px', borderBottom: '1px solid var(--line-subtle)' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)' }}>{user?.name}</div>
                    <div className="small soft" style={{ marginTop: 2, wordBreak: 'break-all' }}>{user?.email}</div>
                    <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <Badge kind="purple">{user?.role || 'member'}</Badge>
                      <Badge kind="gray">{tenant?.plan || 'trial'}</Badge>
                    </div>
                  </div>
                  <div className="popover-body">
                    <Link href="/docs" className="popover-item popover-item-row" role="menuitem">
                      Documents
                    </Link>
                    <Link href="/support" className="popover-item popover-item-row" role="menuitem">
                      Support
                    </Link>
                    <div className="popover-divider" />
                    <button
                      type="button"
                      className="popover-item popover-item-row"
                      role="menuitem"
                      onClick={logout}
                      style={{ color: 'var(--danger-text)' }}
                    >
                      Sign out
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="content page-enter" key={pathname}>
          {children}
        </main>
      </div>

      {cmdOpen && (
        <div
          className="modal-backdrop top"
          onClick={() => setCmdOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Quick search"
        >
          <div className="modal modal-lg" onClick={(e) => e.stopPropagation()}>
            <div className="cmd-input-wrap">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--text-soft)" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <path d="M21 21l-4.35-4.35" />
              </svg>
              <input
                ref={cmdInputRef}
                className="cmd-input"
                placeholder="Search pages, documents, or tickets…"
                value={cmdQuery}
                onChange={(e) => setCmdQuery(e.target.value)}
              />
              <span className="kbd">Esc</span>
            </div>

            <div className="cmd-list">
              {cmdResults.pages.length > 0 && (
                <div>
                  <div className="cmd-group-label">Navigation</div>
                  {cmdResults.pages.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="cmd-item"
                      onClick={() => {
                        setCmdOpen(false);
                        router.push(p.href);
                      }}
                    >
                      <span>{p.label}</span>
                      <span className="small soft">{p.hint}</span>
                    </button>
                  ))}
                </div>
              )}

              {cmdResults.docs.length > 0 && (
                <div>
                  <div className="cmd-group-label">Documents</div>
                  {cmdResults.docs.map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      className="cmd-item"
                      onClick={() => {
                        setCmdOpen(false);
                        router.push(d.href);
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{d.label}</span>
                      <Badge kind={d.hint === 'Spreadsheet' ? 'cyan' : 'purple'}>{d.hint}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {cmdResults.tickets.length > 0 && (
                <div>
                  <div className="cmd-group-label">Tickets</div>
                  {cmdResults.tickets.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      className="cmd-item"
                      onClick={() => {
                        setCmdOpen(false);
                        router.push(t.href);
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t.label}</span>
                      <Badge kind="gray">{t.hint}</Badge>
                    </button>
                  ))}
                </div>
              )}

              {cmdResults.pages.length === 0 && cmdResults.docs.length === 0 && cmdResults.tickets.length === 0 && (
                <div style={{ padding: '28px 16px', textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
                  No matching results for &ldquo;{cmdQuery}&rdquo;.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

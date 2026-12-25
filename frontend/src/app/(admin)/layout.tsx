'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, clearToken, getToken, initials } from '@/lib/api';

type User = { id: string; name: string; email: string; role: string };
type Tenant = { id: string; name: string; slug: string; plan: string };

const NAV: { href: string; label: string; icon: string }[] = [
  { href: '/docs', label: 'Docs', icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z' },
];

function Icon({ d }: { d: string }) {
  return (
    <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [ready, setReady] = useState(false);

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

  function logout() {
    clearToken();
    router.push('/login');
  }

  if (!ready) {
    return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: '#6b7280' }}>Loading workspaceâ€¦</div>;
  }

  const title = NAV.find((n) => pathname === n.href || (n.href !== '/dashboard' && pathname.startsWith(n.href)))?.label || 'Workspace';

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          <img src="/brand/finall-mark.svg" alt="" className="brand-logo" width={34} height={34} />
          <div style={{ minWidth: 0 }}>
            <div className="brand-name">finall</div>
            <div className="brand-sub">{tenant?.name || 'Workspace'}</div>
          </div>
        </div>

        <div className="sidebar-section">Workspace</div>
        <ul className="nav-list">
          {NAV.map((item) => {
            const active = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href));
            return (
              <li key={item.href}>
                <Link href={item.href} className={`nav-link ${active ? 'active' : ''}`}>
                  <Icon d={item.icon} />
                  <span>{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>

        <div className="sidebar-foot">
          <div className="user-card">
            <div className="avatar">{initials(user?.name)}</div>
            <div className="user-meta">
              <div className="user-name">{user?.name}</div>
              <div className="user-email">{user?.email}</div>
            </div>
            <button className="btn btn-ghost btn-sm" onClick={logout} title="Sign out" style={{ color: '#9ca3af', padding: 6 }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" strokeLinecap="round" strokeLinejoin="round"/></svg>
            </button>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            <div className="page-title">{title}</div>
          </div>
          <div className="topbar-right">
            <span className="badge badge-gray"><span className="dot" />{tenant?.plan || 'trial'} plan</span>
          </div>
        </header>
        <main className="content">{children}</main>
      </div>
    </div>
  );
}



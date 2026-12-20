'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, setToken } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api<{ token: string }>('/auth/login', { body: { email, password }, auth: false });
      setToken(res.token);
      router.push('/dashboard');
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-brand">
          <img src="/brand/finall-mark.svg" alt="" className="brand-logo" width={38} height={38} />
          <div>
            <div className="brand-name" style={{ color: '#0b1b3a', fontSize: 20, fontWeight: 800, letterSpacing: '-.03em' }}>finall</div>
            <div className="brand-sub">Invoice audit workspace</div>
          </div>
        </div>
        <h1 className="auth-title">Sign in</h1>
        <p className="auth-sub">Review invoice emails, reconcile payments, and catch AP risks before money goes out the door.</p>
        {error && <div className="error-banner" style={{ marginBottom: 16 }}>{error}</div>}
        <form className="auth-form" onSubmit={onSubmit}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" required />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="â€¢â€¢â€¢â€¢â€¢â€¢â€¢â€¢" required />
          </div>
          <button className="btn btn-primary" type="submit" disabled={loading} style={{ justifyContent: 'center', marginTop: 4 }}>
            {loading ? 'Signing inâ€¦' : 'Sign in'}
          </button>
        </form>
        <div className="auth-footer">
          New workspace? <Link href="/register">Create an account</Link>
        </div>
        <div style={{ textAlign: 'center', marginTop: 12, fontSize: 12, color: '#6b7280' }}>
          <Link href="/privacy">Privacy Policy</Link> &middot; <Link href="/terms">Terms of Service</Link>
        </div>
      </div>
    </div>
  );
}



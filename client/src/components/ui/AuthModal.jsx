import React, { useState } from 'react';
import { X, Shield } from 'lucide-react';
import { useArchStore } from '../../store/useArchStore.js';

export function AuthModal({ onAuthSuccess }) {
  const open = useArchStore((s) => s.authModalOpen);
  const currentUser = useArchStore((s) => s.user);
  const [mode, setMode] = useState('login');
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;
  const close = () => useArchStore.getState().setAuthModalOpen(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const body = mode === 'register' ? { email, name, password } : { email, password };
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error?.message || 'Authentication failed');
        return;
      }
      useArchStore.getState().setAuthSession({ user: data.user, accessToken: data.accessToken });
      await onAuthSuccess?.(data.accessToken);
      close();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div onClick={close} style={backdropStyle}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Account Authentication"
        onClick={(e) => e.stopPropagation()}
        style={modalStyle}
      >
        <div style={headerStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Shield size={16} color="#38bdf8" />
            <span style={{ fontWeight: 700, fontSize: 14 }}>ArchSync Account</span>
          </div>
          <button type="button" onClick={close} style={{ background: 'none', border: 'none', color: '#94a3b8', cursor: 'pointer' }}>
            <X size={15} />
          </button>
        </div>

        <div style={{ padding: 16 }}>
          {currentUser && (
            <div style={{ marginBottom: 12, padding: 10, borderRadius: 8, background: 'rgba(56,189,248,0.1)', fontSize: 12, color: '#bae6fd' }}>
              Signed in as <strong>{currentUser.name}</strong> ({currentUser.email})
            </div>
          )}

          <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
            <button type="button" onClick={() => setMode('login')} style={tabBtn(mode === 'login')}>
              Sign In
            </button>
            <button type="button" onClick={() => setMode('register')} style={tabBtn(mode === 'register')}>
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {mode === 'register' && (
              <input
                type="text"
                required
                placeholder="Display Name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                style={inputStyle}
              />
            )}
            <input
              type="email"
              required
              placeholder="Email address"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              style={inputStyle}
            />
            <input
              type="password"
              required
              minLength={8}
              placeholder="Password (min 8 chars)"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={inputStyle}
            />

            {error && <div style={{ color: '#fca5a5', fontSize: 12 }}>{error}</div>}

            <button
              type="submit"
              disabled={submitting}
              style={{
                marginTop: 4,
                padding: '9px 14px',
                borderRadius: 6,
                border: 'none',
                background: '#fafafa',
                color: '#09090b',
                fontWeight: 600,
                fontSize: 12.5,
                cursor: 'pointer',
              }}
            >
              {submitting ? 'Authenticating...' : mode === 'register' ? 'Register' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

const backdropStyle = {
  position: 'fixed',
  inset: 0,
  background: 'rgba(0, 0, 0, 0.72)',
  backdropFilter: 'blur(4px)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  zIndex: 100,
};

const modalStyle = {
  width: 380,
  maxWidth: '92vw',
  borderRadius: 10,
  background: '#111113',
  border: '1px solid var(--border-strong)',
  boxShadow: '0 24px 60px rgba(0,0,0,0.72)',
  overflow: 'hidden',
};

const headerStyle = {
  padding: '12px 14px',
  borderBottom: '1px solid var(--border-subtle)',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
};

const inputStyle = {
  padding: '8px 10px',
  borderRadius: 6,
  border: '1px solid var(--border-subtle)',
  background: '#18181b',
  color: '#fafafa',
  fontSize: 12.5,
  outline: 'none',
};

const tabBtn = (active) => ({
  flex: 1,
  padding: '6px 10px',
  borderRadius: 6,
  border: '1px solid var(--border-subtle)',
  background: active ? '#27272a' : 'transparent',
  color: active ? '#fafafa' : '#a1a1aa',
  fontWeight: 600,
  fontSize: 12,
  cursor: 'pointer',
});

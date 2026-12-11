import { useCallback, useEffect, useState } from 'react';
import { useArchStore } from '../store/useArchStore.js';

const SESSION_HINT_KEY = 'archsync_has_session';

export function useAuth() {
  const user = useArchStore((s) => s.user);
  const accessToken = useArchStore((s) => s.accessToken);
  const setAuthSession = useArchStore((s) => s.setAuthSession);
  const setWorkspaces = useArchStore((s) => s.setWorkspaces);
  const setActiveWorkspace = useArchStore((s) => s.setActiveWorkspace);
  const [bootstrapping, setBootstrapping] = useState(true);

  const apiFetch = useCallback(
    async (url, options = {}) => {
      const token = useArchStore.getState().accessToken;
      const res = await fetch(url, {
        ...options,
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(options.headers || {}),
        },
      });

      if (res.status === 401 && !url.includes('/api/auth/refresh') && !url.includes('/api/auth/login')) {
        const refreshRes = await fetch('/api/auth/refresh', {
          method: 'POST',
          credentials: 'include',
        });
        if (refreshRes.ok) {
          const data = await refreshRes.json();
          setAuthSession({ user: data.user, accessToken: data.accessToken });
          return fetch(url, {
            ...options,
            credentials: 'include',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${data.accessToken}`,
              ...(options.headers || {}),
            },
          });
        }
      }

      return res;
    },
    [setAuthSession]
  );

  const loadWorkspacesAndJoin = useCallback(
    async (tokenOverride = null) => {
      const headers = tokenOverride ? { Authorization: `Bearer ${tokenOverride}` } : {};
      const wsListRes = await apiFetch('/api/workspaces', { headers });
      if (!wsListRes.ok) return;
      const { workspaces } = await wsListRes.json();
      setWorkspaces(workspaces || []);

      const urlWsId = new URLSearchParams(window.location.search).get('workspace');
      const targetId = urlWsId || workspaces?.[0]?.id;
      if (targetId) {
        const detailRes = await apiFetch(`/api/workspaces/${targetId}`, { headers });
        if (detailRes.ok) {
          const { workspace, cacheStats } = await detailRes.json();
          setActiveWorkspace(workspace, workspace.role || 'editor');
          if (cacheStats) useArchStore.getState().setCacheStats(cacheStats);
        }
      }
    },
    [apiFetch, setActiveWorkspace, setWorkspaces]
  );

  useEffect(() => {
    let cancelled = false;

    async function fetchWithWakeRetry(url, init, attempts = 4) {
      for (let i = 0; i < attempts; i++) {
        try {
          const res = await fetch(url, init);
          if (res.status < 500 || i === attempts - 1) return res;
        } catch (err) {
          if (i === attempts - 1) throw err;
        }
        await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
      }
    }

    async function bootstrap() {
      try {
        const urlWsId = new URLSearchParams(window.location.search).get('workspace') || '';
        const wsQuery = urlWsId ? `&workspace=${encodeURIComponent(urlWsId)}` : '';
        const hasHint = (() => {
          try {
            return window.localStorage.getItem(SESSION_HINT_KEY) === '1';
          } catch {
            return false;
          }
        })();

        let res = null;
        // Single-roundtrip bootstrap: avoid wasted 401 refresh RTT for first-time visitors
        if (hasHint) {
          res = await fetchWithWakeRetry(`/api/auth/refresh?bootstrap=1${wsQuery}`, {
            method: 'POST',
            credentials: 'include',
          });
        }

        if (!res || !res.ok) {
          res = await fetchWithWakeRetry(`/api/auth/demo?bootstrap=1${wsQuery}`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Architect' }),
          });
        }

        if (res.ok && !cancelled) {
          try {
            window.localStorage.setItem(SESSION_HINT_KEY, '1');
          } catch {
            // ignore storage restrictions
          }
          const data = await res.json();
          setAuthSession({ user: data.user, accessToken: data.accessToken });

          if (data.workspaces && data.activeWorkspace) {
            setWorkspaces(data.workspaces);
            setActiveWorkspace(data.activeWorkspace, data.activeWorkspace.role || 'editor');
          } else {
            await loadWorkspacesAndJoin(data.accessToken);
          }
        }
      } catch (err) {
        console.error('Auth bootstrap error:', err);
      } finally {
        if (!cancelled) setBootstrapping(false);
      }
    }

    bootstrap();
    return () => {
      cancelled = true;
    };
  }, [loadWorkspacesAndJoin, setActiveWorkspace, setAuthSession, setWorkspaces]);

  return {
    user,
    accessToken,
    bootstrapping,
    apiFetch,
    loadWorkspacesAndJoin,
  };
}

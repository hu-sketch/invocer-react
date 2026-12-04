import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, getToken, setToken, onUnauthorized } from '../lib/api.js';
import { setCurrencySymbol } from '../lib/format.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [settings, setSettings] = useState({});
  // 'checking' while validating a stored token on first load.
  const [status, setStatus] = useState(() => (getToken() ? 'checking' : 'signed-out'));

  const applySettings = useCallback((s) => {
    setSettings(s);
    setCurrencySymbol(s.currency_symbol);
  }, []);

  const reloadSettings = useCallback(async () => {
    const s = await api('/settings');
    applySettings(s);
    return s;
  }, [applySettings]);

  const clearSession = useCallback(() => {
    setToken(null);
    setUser(null);
    setSettings({});
    setStatus('signed-out');
  }, []);

  // Any 401 from the API → sign out locally.
  useEffect(() => { onUnauthorized(clearSession); }, [clearSession]);

  // Validate a stored token on startup.
  useEffect(() => {
    if (status !== 'checking') return;
    let cancelled = false;
    (async () => {
      try {
        const [me, s] = await Promise.all([api('/auth/me'), api('/settings')]);
        if (cancelled) return;
        setUser(me);
        applySettings(s);
        setStatus('signed-in');
      } catch {
        if (!cancelled) clearSession();
      }
    })();
    return () => { cancelled = true; };
  }, [status, applySettings, clearSession]);

  const login = useCallback(async (username, password) => {
    const { token, user: u } = await api('/auth/login', { method: 'POST', body: { username, password } });
    setToken(token);
    setUser(u);
    try { applySettings(await api('/settings')); } catch { /* non-fatal */ }
    setStatus('signed-in');
    return u;
  }, [applySettings]);

  /** Use a session obtained elsewhere (first-run setup returns one). */
  const adoptSession = useCallback(async (token, u) => {
    setToken(token);
    setUser(u);
    try { applySettings(await api('/settings')); } catch { /* non-fatal */ }
    setStatus('signed-in');
  }, [applySettings]);

  const logout = useCallback(async () => {
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    clearSession();
  }, [clearSession]);

  const value = useMemo(() => ({
    user, setUser, settings, reloadSettings, applySettings, status, login, logout, adoptSession,
    hasRole: (...roles) => !!user && roles.includes(user.role),
  }), [user, settings, reloadSettings, applySettings, status, login, logout, adoptSession]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

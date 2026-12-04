import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, onLicenseRequired } from '../lib/api.js';
import { useAuth } from './AuthContext.jsx';

const LicenseContext = createContext(null);

/** Re-check now and then, so a plan that runs out while the app is open is noticed. */
const REFRESH_MS = 10 * 60 * 1000;

/**
 * Subscription state for the whole app:
 *   const { license, ready, refresh, redeem } = useLicense();
 * `license` is null until the first answer arrives (see backend/license.js → status());
 * `ready` turns true once that first check has finished, whether it worked or not.
 */
export function LicenseProvider({ children }) {
  const { status } = useAuth();
  const [license, setLicense] = useState(null);
  const [ready, setReady] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const s = await api('/license/status');
      setLicense(s);
      return s;
    } catch {
      return null; // server unreachable: keep what we know
    } finally {
      setReady(true);
    }
  }, []);

  // On load, and again whenever someone signs in or out (first-run setup starts the trial).
  useEffect(() => { refresh(); }, [refresh, status]);

  useEffect(() => {
    onLicenseRequired(refresh);
    const timer = setInterval(refresh, REFRESH_MS);
    window.addEventListener('focus', refresh);
    return () => {
      onLicenseRequired(null);
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  /** Enter a voucher. Resolves with the server's answer; rejects with a message to show. */
  const redeem = useCallback(async (code) => {
    const result = await api('/license/redeem', { method: 'POST', body: { code } });
    setLicense(result.license);
    return result;
  }, []);

  const value = useMemo(() => ({ license, ready, refresh, redeem }), [license, ready, refresh, redeem]);
  return <LicenseContext.Provider value={value}>{children}</LicenseContext.Provider>;
}

export const useLicense = () => useContext(LicenseContext);

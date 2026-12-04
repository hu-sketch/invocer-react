import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';

/**
 * Fetch data from the API and re-fetch when `path` or `query` change.
 *   const { data, loading, error, reload, setData } = useApi('/products', { q });
 * Pass path = null to skip fetching.
 */
export function useApi(path, query) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(!!path);
  const [error, setError] = useState(null);
  const key = path ? path + JSON.stringify(query || {}) : null;
  const reqId = useRef(0);

  const load = useCallback(async () => {
    if (!path) return;
    const id = ++reqId.current;
    setLoading(true);
    setError(null);
    try {
      const d = await api(path, { query });
      if (id === reqId.current) setData(d);
    } catch (e) {
      if (id === reqId.current) setError(e);
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => { load(); }, [load]);

  return { data, loading, error, reload: load, setData };
}

/** Debounce a fast-changing value (e.g. search box) before using it in a query. */
export function useDebounced(value, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

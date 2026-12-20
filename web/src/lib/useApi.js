import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';

/**
 * Minimal data-fetching hook. Keeps previous data while reloading so the page
 * does not flash empty during an action.
 */
export function useApi(path) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const result = await api.get(path);
      setData(result);
      setError(null);
      return result;
    } catch (err) {
      setError(err);
      return null;
    } finally {
      setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .get(path)
      .then((result) => {
        if (active) {
          setData(result);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) setError(err);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path]);

  return { data, loading, error, reload };
}

/**
 * Same shape as useApi, but refreshes on an interval and pauses while the tab
 * is hidden. Used by the public live donation map.
 */
export function usePollingApi(path, intervalMs = 15000) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(
    async (initial = false) => {
      if (initial) setLoading(true);
      try {
        const result = await api.get(path);
        setData(result);
        setError(null);
        return result;
      } catch (err) {
        setError(err);
        return null;
      } finally {
        if (initial) setLoading(false);
      }
    },
    [path],
  );

  useEffect(() => {
    load(true);
    const timer = window.setInterval(() => {
      if (!document.hidden) load(false);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [load, intervalMs]);

  return { data, loading, error, reload: () => load(true) };
}

/**
 * Runs a write and exposes busy/error/success state. Never throws, so callers
 * cannot create unhandled rejections from form handlers.
 */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);

  const run = useCallback(async (fn, successMessage) => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const result = await fn();
      if (successMessage) {
        setMessage(typeof successMessage === 'function' ? successMessage(result) : successMessage);
      }
      return { ok: true, result };
    } catch (err) {
      setError(err);
      return { ok: false, error: err };
    } finally {
      setBusy(false);
    }
  }, []);

  function clear() {
    setError(null);
    setMessage(null);
  }

  return { busy, error, message, run, clear, setMessage };
}

/** Reusable idempotency keys for retryable claim submissions. */
export function useIdempotencyKeys() {
  const [keys] = useState(() => new Map());
  const get = useCallback(
    (scope) => {
      if (!keys.has(scope)) keys.set(scope, crypto.randomUUID());
      return keys.get(scope);
    },
    [keys],
  );
  const clear = useCallback(
    (scope) => {
      keys.delete(scope);
    },
    [keys],
  );
  return { get, clear };
}

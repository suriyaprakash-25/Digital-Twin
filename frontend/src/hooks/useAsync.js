import { useCallback, useEffect, useRef, useState } from 'react';
import { getErrorMessage } from '../utils/api';
import {
  DEFAULT_MAX_AGE_MS,
  DEFAULT_STALE_TIME_MS,
  dedupeInFlight,
  getQueryCacheVersion,
  readQueryCache,
  writeQueryCache,
} from '../utils/queryCache';

/**
 * Runs an async loader and tracks `{ data, error, loading, refreshing }`.
 *
 * - `loading` is true while a foreground load runs (first load, retry).
 * - `refetch({ silent: true })` sets `refreshing` instead and keeps the current data
 *   on screen, so polling never flickers; a failed silent refresh keeps the last
 *   good data and does not replace it with an error.
 * - Optional `cacheKey` enables in-memory stale-while-revalidate caching and
 *   in-flight request deduplication across tab/route switches (cleared on logout
 *   and API mutations via `queryCache`).
 * - Responses from superseded calls, or arriving after unmount, are ignored.
 * - `deps` re-run the loader; pass `immediate: false` to only run on demand.
 */
export function useAsync(loader, deps = [], {
  immediate = true,
  initialData = null,
  onError,
  cacheKey = null,
  staleTimeMs = DEFAULT_STALE_TIME_MS,
  maxAgeMs = DEFAULT_MAX_AGE_MS,
} = {}) {
  const [state, setState] = useState(() => {
    const cached = immediate && cacheKey ? readQueryCache(cacheKey, { staleTimeMs, maxAgeMs }) : null;
    if (cached) {
      return { data: cached.data, error: null, loading: false, refreshing: cached.isStale };
    }
    return { data: initialData, error: null, loading: immediate, refreshing: false };
  });
  const loaderRef = useRef(loader);
  const onErrorRef = useRef(onError);
  const cacheKeyRef = useRef(cacheKey);
  const staleTimeRef = useRef(staleTimeMs);
  const maxAgeRef = useRef(maxAgeMs);
  const hasDataRef = useRef(Boolean(immediate && cacheKey && readQueryCache(cacheKey, { staleTimeMs, maxAgeMs })));
  const latestDataRef = useRef(state.data);
  const callIdRef = useRef(0);
  const mountedRef = useRef(false);

  useEffect(() => {
    loaderRef.current = loader;
    onErrorRef.current = onError;
    cacheKeyRef.current = cacheKey;
    staleTimeRef.current = staleTimeMs;
    maxAgeRef.current = maxAgeMs;
  });

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const run = useCallback(async ({ silent = false } = {}, { respectFreshness = false } = {}) => {
    const callId = ++callIdRef.current;
    const isCurrent = () => mountedRef.current && callId === callIdRef.current;
    const key = cacheKeyRef.current;
    let background = silent && hasDataRef.current;

    if (respectFreshness && key) {
      const cached = readQueryCache(key, {
        staleTimeMs: staleTimeRef.current,
        maxAgeMs: maxAgeRef.current,
      });
      if (cached) {
        hasDataRef.current = true;
        latestDataRef.current = cached.data;
        if (!cached.isStale) {
          if (isCurrent()) {
            setState({ data: cached.data, error: null, loading: false, refreshing: false });
          }
          return cached.data;
        }
        background = true;
        if (isCurrent()) {
          setState({ data: cached.data, error: null, loading: false, refreshing: true });
        }
      }
    }

    if (!respectFreshness || !background) {
      setState((prev) => (background
        ? { ...prev, refreshing: true }
        : { ...prev, loading: true, error: null }));
    }

    const version = getQueryCacheVersion();
    try {
      const data = key
        ? await dedupeInFlight(key, () => loaderRef.current())
        : await loaderRef.current();
      if (key) writeQueryCache(key, data, version);
      if (isCurrent()) {
        hasDataRef.current = true;
        latestDataRef.current = data;
        setState({ data, error: null, loading: false, refreshing: false });
      }
      return data;
    } catch (err) {
      const message = getErrorMessage(err);
      if (isCurrent()) {
        setState((prev) => ({
          ...prev,
          error: background ? prev.error : message,
          loading: false,
          refreshing: false,
        }));
        onErrorRef.current?.(err, message);
      }
      return undefined;
    }
  }, []);

  useEffect(() => {
    if (!immediate) return undefined;
    // Defer to a microtask so the effect body itself never sets state synchronously.
    let cancelled = false;
    Promise.resolve().then(() => { if (!cancelled) run({}, { respectFreshness: true }); });
    return () => { cancelled = true; };
    // `deps` is the caller's dependency list for the loader.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const setData = useCallback((updater) => {
    const next = typeof updater === 'function' ? updater(latestDataRef.current) : updater;
    latestDataRef.current = next;
    if (cacheKeyRef.current) writeQueryCache(cacheKeyRef.current, next);
    setState((prev) => ({ ...prev, data: next }));
  }, []);

  return { ...state, refetch: run, setData };
}

/** Alias that reads better at call sites: `useApiQuery(() => apiGet('/x'), [id])`. */
export const useApiQuery = useAsync;

export default useAsync;

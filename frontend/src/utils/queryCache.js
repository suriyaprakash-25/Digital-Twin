// Bounded in-memory stale-while-revalidate cache and in-flight request deduplicator.
// Scoped strictly to the current browser tab / authenticated user session; cleared
// automatically on logout, account switch, or any mutating API call.

const MAX_ENTRIES = 100;
export const DEFAULT_STALE_TIME_MS = 30_000;
export const DEFAULT_MAX_AGE_MS = 300_000;

const cache = new Map();
const inFlight = new Map();
let cacheVersion = 0;

function evictIfNeeded() {
  while (cache.size > MAX_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
}

/** Returns the current cache invalidation epoch (used to drop stale writes). */
export function getQueryCacheVersion() {
  return cacheVersion;
}

/**
 * Reads a cached value for `key`.
 * Returns `{ data, isStale }` if present and within `maxAgeMs`, else `null`.
 */
export function readQueryCache(key, {
  staleTimeMs = DEFAULT_STALE_TIME_MS,
  maxAgeMs = DEFAULT_MAX_AGE_MS,
  now = Date.now(),
} = {}) {
  if (!key) return null;
  const entry = cache.get(key);
  if (!entry) return null;
  const age = now - entry.updatedAt;
  if (age > maxAgeMs) {
    cache.delete(key);
    return null;
  }
  // Refresh LRU order on read.
  cache.delete(key);
  cache.set(key, entry);
  return { data: entry.data, isStale: age >= staleTimeMs };
}

/**
 * Writes `data` to `key` unless the cache was invalidated since `version` was captured.
 */
export function writeQueryCache(key, data, version = cacheVersion, now = Date.now()) {
  if (!key || version !== cacheVersion) return false;
  cache.delete(key);
  cache.set(key, { data, updatedAt: now });
  evictIfNeeded();
  return true;
}

/** Removes entries whose key starts with `prefix` and bumps the epoch. */
export function invalidateQueryCache(prefix) {
  if (!prefix) return;
  cacheVersion += 1;
  for (const key of cache.keys()) {
    if (key.startsWith(prefix)) cache.delete(key);
  }
  for (const key of inFlight.keys()) {
    if (key.startsWith(prefix)) inFlight.delete(key);
  }
}

/** Clears all cached entries and in-flight entries (call on logout / mutations). */
export function clearQueryCache() {
  cacheVersion += 1;
  cache.clear();
  inFlight.clear();
}

/**
 * Ensures concurrent callers for the same `key` share one in-flight promise.
 * If the cache is invalidated while the request is pending, its entry is evicted
 * immediately so subsequent callers start a fresh request.
 */
export function dedupeInFlight(key, factory) {
  if (!key) return factory();
  const existing = inFlight.get(key);
  if (existing) return existing;
  const version = cacheVersion;
  const promise = Promise.resolve()
    .then(factory)
    .finally(() => {
      if (cacheVersion === version && inFlight.get(key) === promise) {
        inFlight.delete(key);
      }
    });
  inFlight.set(key, promise);
  return promise;
}

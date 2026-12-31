import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearQueryCache,
  dedupeInFlight,
  getQueryCacheVersion,
  invalidateQueryCache,
  readQueryCache,
  writeQueryCache,
} from './queryCache';

describe('queryCache', () => {
  beforeEach(() => {
    clearQueryCache();
  });

  it('returns fresh hit, then stale hit, then null after maxAgeMs', () => {
    writeQueryCache('k1', { value: 42 }, getQueryCacheVersion(), 1000);

    expect(readQueryCache('k1', { staleTimeMs: 30_000, maxAgeMs: 300_000, now: 10_000 }))
      .toEqual({ data: { value: 42 }, isStale: false });

    expect(readQueryCache('k1', { staleTimeMs: 30_000, maxAgeMs: 300_000, now: 35_000 }))
      .toEqual({ data: { value: 42 }, isStale: true });

    expect(readQueryCache('k1', { staleTimeMs: 30_000, maxAgeMs: 300_000, now: 305_000 }))
      .toBeNull();
  });

  it('evicts the least recently used entry beyond MAX_ENTRIES (100)', () => {
    const v = getQueryCacheVersion();
    for (let i = 0; i < 100; i += 1) {
      writeQueryCache(`item:${i}`, i, v, 1000);
    }
    // Touch item:0 so item:1 becomes the oldest.
    expect(readQueryCache('item:0', { now: 1001 })?.data).toBe(0);

    writeQueryCache('item:100', 100, v, 1002);
    expect(readQueryCache('item:0', { now: 1003 })?.data).toBe(0);
    expect(readQueryCache('item:1', { now: 1003 })).toBeNull();
    expect(readQueryCache('item:100', { now: 1003 })?.data).toBe(100);
  });

  it('ignores stale writes after clearQueryCache or invalidateQueryCache', () => {
    const v0 = getQueryCacheVersion();
    invalidateQueryCache('vehicles:');
    expect(writeQueryCache('vehicles:mine', [1, 2], v0)).toBe(false);
    expect(readQueryCache('vehicles:mine')).toBeNull();

    const v1 = getQueryCacheVersion();
    clearQueryCache();
    expect(writeQueryCache('user:dashboard', { ok: true }, v1)).toBe(false);
    expect(readQueryCache('user:dashboard')).toBeNull();
  });

  it('invalidates entries matching a prefix only', () => {
    const v = getQueryCacheVersion();
    writeQueryCache('garage:invoices:1', ['a'], v);
    writeQueryCache('garage:revenue:summary', { total: 100 }, v);
    writeQueryCache('user:dashboard', { ok: true }, v);

    invalidateQueryCache('garage:');
    expect(readQueryCache('garage:invoices:1')).toBeNull();
    expect(readQueryCache('garage:revenue:summary')).toBeNull();
    expect(readQueryCache('user:dashboard')?.data).toEqual({ ok: true });
  });

  it('deduplicates concurrent in-flight promises for the same key', async () => {
    const factory = vi.fn().mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve('shared'), 10))
    );
    const [a, b] = await Promise.all([
      dedupeInFlight('shared:key', factory),
      dedupeInFlight('shared:key', factory),
    ]);
    expect(a).toBe('shared');
    expect(b).toBe('shared');
    expect(factory).toHaveBeenCalledTimes(1);

    // After completion, a new call runs factory again.
    const c = await dedupeInFlight('shared:key', factory);
    expect(c).toBe('shared');
    expect(factory).toHaveBeenCalledTimes(2);
  });
});
